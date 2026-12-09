const express = require('express');
const cors = require('cors');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const util = require('util');
const execPromise = util.promisify(exec);

const app = express();
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.static(__dirname));
app.use('/outputs', express.static(path.join(__dirname, 'outputs')));

// প্রয়োজনীয় ফোল্ডার তৈরি
['uploads', 'outputs', 'temp', 'assets'].forEach(dir => {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir);
});

const upload = multer({ dest: 'uploads/' });

// মেমোরি ভিত্তিক Queue ও GPU ট্র্যাকার (Supabase/Firebase ছাড়াই দ্রুত কাজ করবে)
let jobs = {}; 
let activeWorkers = {}; // workerId -> lastSeenTimestamp

// সক্রিয় GPU ট্র্যাকিং ক্লিনআপ (৩০ সেকেন্ড সাড়া না দিলে অফলাইন)
function getActiveGpuCount() {
    const now = Date.now();
    let count = 0;
    for (const [id, lastSeen] of Object.entries(activeWorkers)) {
        if (now - lastSeen < 30000) count++;
        else delete activeWorkers[id];
    }
    return count;
}

// GPU স্ট্যাটাস API
app.get('/api/gpu-status', (req, res) => {
    res.json({ active_gpus: getActiveGpuCount() });
});

// ধাপ ৩: নতুন ভিডিও জব তৈরি ও ৬০টি কাজে ভাগ করা
app.post('/api/create-job', (req, res) => {
    const { scenes, audioConfig } = req.body;
    const jobId = 'job_' + Date.now();

    jobs[jobId] = {
        id: jobId,
        state: 'processing_videos', // processing_videos -> merging -> completed
        audioConfig,
        total_scenes: scenes.length,
        completed_scenes: 0,
        tasks: scenes.map(s => ({
            scene_number: s.scene_number,
            visual_prompt: s.visual_prompt,
            voice_text: s.voice_text,
            sfx: s.sfx,
            status: 'pending', // pending -> assigned -> done
            assigned_to: null,
            assigned_at: null,
            video_path: null
        })),
        video_url: null
    };

    res.json({ jobId, message: 'Queue তৈরি হয়েছে' });
});

// ধাপ ৪: GPU Worker-কে পেন্ডিং কাজ দেওয়া (Parallel Processing)
app.get('/api/get-task', (req, res) => {
    const workerId = req.query.worker_id || 'unknown_gpu';
    activeWorkers[workerId] = Date.now(); // GPU অনলাইন মার্ক করা

    const now = Date.now();

    for (const job of Object.values(jobs)) {
        if (job.state !== 'processing_videos') continue;

        // যদি কোনো GPU ৩ মিনিটের বেশি সময় ধরে কাজ আটকে রাখে, তা আবার pending করা
        job.tasks.forEach(t => {
            if (t.status === 'assigned' && (now - t.assigned_at > 180000)) {
                t.status = 'pending';
            }
        });

        const nextTask = job.tasks.find(t => t.status === 'pending');
        if (nextTask) {
            nextTask.status = 'assigned';
            nextTask.assigned_to = workerId;
            nextTask.assigned_at = now;

            return res.json({
                has_task: true,
                job_id: job.id,
                scene_number: nextTask.scene_number,
                visual_prompt: nextTask.visual_prompt
            });
        }
    }

    res.json({ has_task: false });
});

// GPU Worker থেকে তৈরি হওয়া ৫ সেকেন্ডের ক্লিপ গ্রহণ করা
app.post('/api/upload-clip', upload.single('video'), async (req, res) => {
    const { job_id, scene_number, worker_id } = req.body;
    activeWorkers[worker_id] = Date.now();

    const job = jobs[job_id];
    if (!job) return res.status(404).json({ error: 'Job not found' });

    const task = job.tasks.find(t => t.scene_number == scene_number);
    if (task && task.status !== 'done') {
        const destPath = path.join(__dirname, 'temp', `${job_id}_scene_${scene_number}.mp4`);
        fs.renameSync(req.file.path, destPath);
        
        task.status = 'done';
        task.video_path = destPath;
        job.completed_scenes = job.tasks.filter(t => t.status === 'done').length;

        // সব ৬০টি ক্লিপ তৈরি হয়ে গেলে ধাপ ৫ শুরু হবে
        if (job.completed_scenes === job.total_scenes && job.state === 'processing_videos') {
            job.state = 'merging';
            processFinalVideo(job); // ব্যাকগ্রাউন্ডে মার্জিং শুরু
        }
    }

    res.json({ success: true });
});

// প্রোগ্রেস চেক API
app.get('/api/job-status/:jobId', (req, res) => {
    const job = jobs[req.params.jobId];
    if (!job) return res.status(404).json({ error: 'Not found' });

    res.json({
        state: job.state,
        completed_scenes: job.completed_scenes,
        total_scenes: job.total_scenes,
        active_gpus: getActiveGpuCount(),
        video_url: job.video_url
    });
});

// ধাপ ৫: Edge TTS দিয়ে বাংলা ভয়েস + মিউজিক + SFX + FFmpeg দিয়ে জোড়া লাগানো
async function processFinalVideo(job) {
    const jobDir = path.join(__dirname, 'temp', job.id);
    if (!fs.existsSync(jobDir)) fs.mkdirSync(jobDir);

    try {
        const concatListPath = path.join(jobDir, 'concat.txt');
        let concatFileContent = '';

        // প্রতিটি Scene এর জন্য আলাদা বাংলা ভয়েস তৈরি ও ৫ সেকেন্ডের ক্লিপের সাথে যুক্ত করা
        for (const task of job.tasks) {
            const voicePath = path.join(jobDir, `voice_${task.scene_number}.mp3`);
            const sceneFinalPath = path.join(jobDir, `final_scene_${task.scene_number}.mp4`);

            // Edge TTS CLI কমান্ড (ফ্রি বাংলা ভয়েস)
            const safeText = task.voice_text.replace(/"/g, '');
            await execPromise(`edge-tts --voice "${job.audioConfig.voice_id}" --text "${safeText}" --write-media "${voicePath}"`);

            // ভিডিও ক্লিপ ও ভয়েস মার্জ করা (ভয়েস ১০০% ভলিউম)
            // যদি ভয়েস ৫ সেকেন্ডের কম হয়, ভিডিও ৫ সেকেন্ডই থাকবে
            await execPromise(`ffmpeg -y -i "${task.video_path}" -i "${voicePath}" -c:v copy -c:a aac -filter:a "volume=1.0" -t 5 "${sceneFinalPath}"`);

            concatFileContent += `file '${sceneFinalPath.replace(/\\/g, '/')}'\n`;
        }

        fs.writeFileSync(concatListPath, concatFileContent);

        const mergedVideoPath = path.join(jobDir, 'merged_raw.mp4');
        const finalOutputPath = path.join(__dirname, 'outputs', `${job.id}.mp4`);

        // সব ৬০টি ক্লিপ জোড়া লাগানো
        await execPromise(`ffmpeg -y -f concat -safe 0 -i "${concatListPath}" -c copy "${mergedVideoPath}"`);

        // ব্যাকগ্রাউন্ড মিউজিক (১৫% ভলিউম) মিক্স করা (যদি মিউজিক ফাইল থাকে)
        const musicFile = path.join(__dirname, 'assets', `${job.audioConfig.bg_music}.mp3`);
        if (job.audioConfig.bg_music !== 'none' && fs.existsSync(musicFile)) {
            await execPromise(`ffmpeg -y -i "${mergedVideoPath}" -stream_loop -1 -i "${musicFile}" -filter_complex "[0:a]volume=1.0[a1];[1:a]volume=0.15[a2];[a1][a2]amix=inputs=2:duration=first:dropout_transition=2[aout]" -map 0:v -map "[aout]" -c:v copy -c:a aac "${finalOutputPath}"`);
        } else {
            fs.copyFileSync(mergedVideoPath, finalOutputPath);
        }

        job.video_url = `/outputs/${job.id}.mp4`;
        job.state = 'completed';
    } catch (err) {
        console.error("FFmpeg/TTS Error:", err);
    }
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Star Video AI Server running on port ${PORT}`);
});
