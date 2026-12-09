const API_BASE_URL = window.location.origin; // Render/Local সার্ভারের URL
let currentScript = [];
let currentJobId = null;
let pollingInterval = null;

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('serverUrlDisplay').innerText = API_BASE_URL;
    
    // লোকাল স্টোরেজ থেকে সেভ করা API Key লোড করা
    const savedKey = localStorage.getItem('gemini_api_key');
    if (savedKey) document.getElementById('apiKeyInput').value = savedKey;

    document.getElementById('apiKeyInput').addEventListener('change', (e) => {
        localStorage.setItem('gemini_api_key', e.target.value.trim());
    });

    // GPU কানেকশন চেক করা (প্রতি ৫ সেকেন্ডে)
    checkGpuStatus();
    setInterval(checkGpuStatus, 5000);
});

// সক্রিয় GPU সংখ্যা দেখা
async function checkGpuStatus() {
    try {
        const res = await fetch(`${API_BASE_URL}/api/gpu-status`);
        const data = await res.json();
        const badge = document.getElementById('gpuCount');
        badge.innerText = `${data.active_gpus} টি চালু আছে`;
        badge.style.background = data.active_gpus > 0 ? '#0f9d58' : '#d93025';
    } catch (e) {
        console.log("সার্ভার কানেকশন অপেক্ষমান...");
    }
}

// "+ GPU যোগ করো" বাটন
document.getElementById('addGpuBtn').addEventListener('click', () => {
    const guide = document.getElementById('gpuGuide');
    guide.classList.toggle('hidden');
});

// ধাপ ১: "আইডিয়া দাও" বাটন
document.getElementById('getIdeaBtn').addEventListener('click', async () => {
    const apiKey = document.getElementById('apiKeyInput').value.trim();
    const topic = document.getElementById('topicInput').value.trim();

    if (!apiKey) return alert("দয়া করে প্রথমে আপনার Gemini API Key দিন!");
    if (!topic) return alert("আপনি কি নিয়ে ভিডিও বানাতে চান তা লিখুন!");

    const btn = document.getElementById('getIdeaBtn');
    btn.disabled = true;
    btn.innerText = "⏳ আইডিয়া খোঁজা হচ্ছে...";

    try {
        const ideas = await GeminiService.generateIdeas(apiKey, topic);
        const container = document.getElementById('ideasContainer');
        container.innerHTML = "";

        ideas.forEach((idea, index) => {
            const div = document.createElement('div');
            div.className = 'idea-item';
            div.innerText = `${index + 1}. ${idea}`;
            div.onclick = () => {
                document.querySelectorAll('.idea-item').forEach(el => el.classList.remove('selected'));
                div.classList.add('selected');
                document.getElementById('storyInput').value = idea;
            };
            container.appendChild(div);
        });
    } catch (err) {
        alert("সমস্যা হয়েছে: " + err.message);
    } finally {
        btn.disabled = false;
        btn.innerText = "💡 আইডিয়া দাও";
    }
});

// ধাপ ২: "গল্প লেখো" বাটন
document.getElementById('generateScriptBtn').addEventListener('click', async () => {
    const apiKey = document.getElementById('apiKeyInput').value.trim();
    const story = document.getElementById('storyInput').value.trim();
    const sceneCount = parseInt(document.getElementById('durationSelect').value);

    if (!apiKey) return alert("দয়া করে আপনার Gemini API Key দিন!");
    if (!story) return alert("দয়া করে একটি আইডিয়া বাছুন অথবা গল্প লিখুন!");

    const btn = document.getElementById('generateScriptBtn');
    btn.disabled = true;
    btn.innerText = `⏳ ${sceneCount}টি দৃশ্যের স্ক্রিপ্ট লেখা হচ্ছে...`;

    try {
        currentScript = await GeminiService.generateScript(apiKey, story, sceneCount);
        const preview = document.getElementById('scriptPreview');
        preview.classList.remove('hidden');
        preview.innerHTML = `<strong>মোট দৃশ্য তৈরি হয়েছে: ${currentScript.length}টি</strong><hr>`;

        currentScript.forEach(scene => {
            preview.innerHTML += `
                <div class="scene-card">
                    <strong>দৃশ্য ${scene.scene_number}:</strong> 🗣️ "${scene.voice_text}" <br>
                    <small>🎥 দৃশ্য: ${scene.visual_prompt} | 🔊 শব্দ: ${scene.sfx}</small>
                </div>
            `;
        });

        document.getElementById('createVideoBtn').disabled = false;
    } catch (err) {
        alert("স্ক্রিপ্ট তৈরিতে সমস্যা: " + err.message);
    } finally {
        btn.disabled = false;
        btn.innerText = "📝 গল্প লেখো (স্ক্রিপ্ট তৈরি)";
    }
});

// ধাপ ৩: "ভিডিও বানাও" বাটন
document.getElementById('createVideoBtn').addEventListener('click', async () => {
    if (currentScript.length === 0) return alert("আগে স্ক্রিপ্ট তৈরি করুন!");

    const btn = document.getElementById('createVideoBtn');
    btn.disabled = true;
    document.getElementById('progressSection').classList.remove('hidden');
    document.getElementById('downloadSection').classList.add('hidden');

    const audioConfig = VoiceService.getAudioConfig();

    try {
        const res = await fetch(`${API_BASE_URL}/api/create-job`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                scenes: currentScript,
                audioConfig: audioConfig
            })
        });

        const data = await res.json();
        currentJobId = data.jobId;
        startProgressPolling(currentJobId, currentScript.length);
    } catch (err) {
        alert("সার্ভারে কাজ পাঠাতে সমস্যা হয়েছে: " + err.message);
        btn.disabled = false;
    }
});

// প্রোগ্রেস আপডেট চেক করা
function startProgressPolling(jobId, totalScenes) {
    const startTime = Date.now();

    pollingInterval = setInterval(async () => {
        try {
            const res = await fetch(`${API_BASE_URL}/api/job-status/${jobId}`);
            const status = await res.json();

            const completed = status.completed_scenes;
            const percent = Math.round((completed / totalScenes) * 100);

            document.getElementById('progressBarFill').style.width = `${percent}%`;
            document.getElementById('progressText').innerText = `${completed}/${totalScenes}টা ভিডিও হইছে...`;

            // আনুমানিক বাকি সময় হিসাব
            if (completed > 0 && completed < totalScenes) {
                const elapsedSec = (Date.now() - startTime) / 1000;
                const avgSecPerScene = elapsedSec / completed;
                const remainingMin = Math.ceil(((totalScenes - completed) * avgSecPerScene) / 60);
                document.getElementById('timeRemaining').innerText = `প্রায় ${remainingMin} মিনিট বাকি`;
            }

            if (status.state === 'processing_videos') {
                document.getElementById('statusDetail').innerText = `ফ্রি GPU দিয়ে ভিডিও ক্লিপ তৈরি হচ্ছে (চালু GPU: ${status.active_gpus}টি)...`;
            } else if (status.state === 'merging') {
                document.getElementById('statusDetail').innerText = "ভয়েস, মিউজিক এবং সব ভিডিও ক্লিপ একসাথে জোড়া লাগানো হচ্ছে...";
                document.getElementById('timeRemaining').innerText = "প্রায় ১ মিনিট বাকি";
            } else if (status.state === 'completed') {
                clearInterval(pollingInterval);
                document.getElementById('progressSection').classList.add('hidden');
                document.getElementById('downloadSection').classList.remove('hidden');
                
                const videoUrl = `${API_BASE_URL}${status.video_url}`;
                document.getElementById('finalVideoPlayer').src = videoUrl;
                document.getElementById('downloadBtn').href = videoUrl;
                document.getElementById('createVideoBtn').disabled = false;
            }
        } catch (e) {
            console.error("Polling error:", e);
        }
    }, 5000);
}
