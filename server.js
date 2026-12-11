const express = require('express');
const cors = require('cors');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const app = express();
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.static(__dirname));

const TMP_DIR = '/tmp';
const upload = multer({ dest: path.join(TMP_DIR, 'uploads') });

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const BUCKET_NAME = 'videos';

const supabase = (SUPABASE_URL && SUPABASE_KEY)
    ? createClient(SUPABASE_URL, SUPABASE_KEY)
    : null;

const memoryJobs = {};
const activeWorkers = {};

function getActiveGpuCount() {
    const now = Date.now();
    let count = 0;
    for (const [id, ts] of Object.entries(activeWorkers)) {
        if (now - ts < 35000) count++;
        else delete activeWorkers[id];
    }
    return count;
}

async function persistJob(job) {
    memoryJobs[job.job_id] = job;
    if (!supabase) return;

    const row = {
        job_id: job.job_id,
        title: job.title || 'Star Video',
        duration_sec: job.duration_sec || (job.total_scenes * 5),
        state: job.state,
        audio_config: job.audio_config || {},
        tasks: job.tasks || [],
        total_scenes: job.total_scenes || 0,
        completed_scenes: job.completed_scenes || 0,
        video_url: job.video_url || null,
        updated_at: new Date().toISOString()
    };

    const { error } = await supabase
        .from('video_jobs')
        .upsert(row, { onConflict: 'job_id' });

    if (error) console.error('Supabase upsert error:', error.message);
}

async function fetchJob(jobId) {
    if (supabase) {
        const { data, error } = await supabase
            .from('video_jobs')
            .select('*')
            .eq('job_id', jobId)
            .single();

        if (!error && data) {
            memoryJobs[jobId] = data;
            return data;
        }
    }
    return memoryJobs[jobId] || null;
}

async function fetchAllJobs() {
    if (supabase) {
        const { data, error } = await supabase
            .from('video_jobs')
            .select('*')
            .order('created_at', { ascending: false });

        if (!error && Array.isArray(data)) return data;
    }
    return Object.values(memoryJobs);
}

app.get('/api/health', (req, res) => {
    res.json({
        ok: true,
        platform: 'vercel',
        supabase_connected: Boolean(supabase),
        active_gpus: getActiveGpuCount()
    });
});

app.get('/api/gpu-status', (req, res) => {
    res.json({ active_gpus: getActiveGpuCount() });
});

app.post('/api/create-job', async (req, res) => {
    try {
        const { title, durationSeconds, scenes, audioConfig } = req.body || {};
        const jobId = 'job_' + Date.now();
        const safeScenes = Array.isArray(scenes) ? scenes : [];

        const job = {
            job_id: jobId,
            title: title || 'Star Video',
            duration_sec: durationSeconds || (safeScenes.length * 5),
            state: 'processing_videos',
            audio_config: audioConfig || {},
            total_scenes: safeScenes.length,
            completed_scenes: 0,
            tasks: safeScenes.map((s) => ({
                scene_number: s.scene_number,
                visual_prompt: s.visual_prompt,
                voice_text: s.voice_text || '',
                sfx: s.sfx || 'none',
                status: 'pending',
                assigned_to: null,
                assigned_at: null,
                clip_path: null
            })),
            video_url: null
        };

        await persistJob(job);
        res.json({ jobId, message: 'Job created' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/get-task', async (req, res) => {
    try {
        const workerId = req.query.worker_id || 'gpu_worker';
        activeWorkers[workerId] = Date.now();
        const now = Date.now();

        const jobs = await fetchAllJobs();

        for (const job of jobs) {
            if (job.state !== 'processing_videos') continue;

            let updated = false;
            const tasks = Array.isArray(job.tasks) ? job.tasks : [];

            tasks.forEach((t) => {
                if (t.status === 'assigned' && t.assigned_at && (now - t.assigned_at > 180000)) {
                    t.status = 'pending';
                    updated = true;
                }
            });

            const nextTask = tasks.find((t) => t.status === 'pending');
            if (nextTask) {
                nextTask.status = 'assigned';
                nextTask.assigned_to = workerId;
                nextTask.assigned_at = now;
                job.tasks = tasks;
                await persistJob(job);

                return res.json({
                    has_task: true,
                    job_id: job.job_id,
                    title: job.title,
                    scene_number: nextTask.scene_number,
                    total_scenes: job.total_scenes,
                    visual_prompt: nextTask.visual_prompt,
                    voice_text: nextTask.voice_text,
                    sfx: nextTask.sfx,
                    audio_config: job.audio_config || {}
                });
            }

            if (updated) {
                job.tasks = tasks;
                await persistJob(job);
            }
        }

        res.json({ has_task: false });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/upload-clip', upload.single('video'), async (req, res) => {
    try {
        const { job_id, scene_number, worker_id } = req.body;
        if (worker_id) activeWorkers[worker_id] = Date.now();

        const job = await fetchJob(job_id);
        if (!job) return res.status(404).json({ error: 'Job not found' });

        let clipStoragePath = null;
        if (req.file && supabase) {
            clipStoragePath = `${job_id}/scene_${scene_number}.mp4`;
            const buf = fs.readFileSync(req.file.path);
            await supabase.storage
                .from(BUCKET_NAME)
                .upload(clipStoragePath, buf, { contentType: 'video/mp4', upsert: true });
        }
        if (req.file && fs.existsSync(req.file.path)) {
            fs.unlinkSync(req.file.path);
        }

        const tasks = Array.isArray(job.tasks) ? job.tasks : [];
        const task = tasks.find((t) => Number(t.scene_number) === Number(scene_number));

        if (task) {
            task.status = 'done';
            task.clip_path = clipStoragePath;
            job.tasks = tasks;
            job.completed_scenes = tasks.filter((t) => t.status === 'done').length;

            if (job.completed_scenes >= job.total_scenes && job.state === 'processing_videos') {
                job.state = 'merging';
            }
            await persistJob(job);
        }

        res.json({ success: true, state: job.state });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Worker থেকে চূড়ান্ত মার্জড MP4 আপলোড ও জব কমপ্লিট মার্ক করা
app.post('/api/complete-job', upload.single('final_video'), async (req, res) => {
    try {
        const { job_id, worker_id, final_url } = req.body;
        if (worker_id) activeWorkers[worker_id] = Date.now();

        const job = await fetchJob(job_id);
        if (!job) return res.status(404).json({ error: 'Job not found' });

        let publicUrl = final_url || job.video_url || null;

        if (req.file && supabase) {
            const storageKey = `${job_id}/final.mp4`;
            const buf = fs.readFileSync(req.file.path);
            const { error } = await supabase.storage
                .from(BUCKET_NAME)
                .upload(storageKey, buf, { contentType: 'video/mp4', upsert: true });

            if (!error) {
                const { data } = supabase.storage.from(BUCKET_NAME).getPublicUrl(storageKey);
                publicUrl = data?.publicUrl || publicUrl;
            }
        }
        if (req.file && fs.existsSync(req.file.path)) {
            fs.unlinkSync(req.file.path);
        }

        job.state = 'completed';
        job.video_url = publicUrl;
        await persistJob(job);

        res.json({ success: true, video_url: publicUrl });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/job-status/:jobId', async (req, res) => {
    const job = await fetchJob(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'Not found' });

    res.json({
        state: job.state,
        completed_scenes: job.completed_scenes,
        total_scenes: job.total_scenes,
        active_gpus: getActiveGpuCount(),
        video_url: job.video_url
    });
});

app.get('/api/completed-jobs', async (req, res) => {
    const jobs = await fetchAllJobs();
    const list = jobs
        .filter((j) => j.state === 'completed' && j.video_url)
        .map((j) => ({
            jobId: j.job_id,
            title: j.title,
            durationSec: j.duration_sec,
            video_url: j.video_url
        }));
    res.json(list);
});

app.post('/api/remerge-job/:jobId', async (req, res) => {
    const job = await fetchJob(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'Not found' });

    job.state = 'merging';
    await persistJob(job);
    res.json({ success: true, state: 'merging' });
});

// লোকাল বা কাস্টম নোড সার্ভার চালালে পোর্টে লিসেন করবে
if (require.main === module) {
    const PORT = process.env.PORT || 3000;
    app.listen(PORT, () => console.log(`Star Video AI Server running on ${PORT}`));
}

module.exports = app;
