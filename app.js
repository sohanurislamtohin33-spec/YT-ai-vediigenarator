const BASE_URL = window.location.origin;
let latestScript = [];
let activeJobId = null;
let pollTimer = null;
let jobStartTime = null;

document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("workerServerUrl").innerText = BASE_URL;

    const savedKey = localStorage.getItem("star_gemini_key") || "";
    document.getElementById("apiKeyInput").value = savedKey;

    setupNavigation();
    setupSettings();
    setupChat();
    refreshGpuCount();
    setInterval(refreshGpuCount, 5000);
});

function setupNavigation() {
    const navChatBtn = document.getElementById("navChatBtn");
    const navSettingsBtn = document.getElementById("navSettingsBtn");
    const chatView = document.getElementById("chatView");
    const settingsView = document.getElementById("settingsView");

    navChatBtn.addEventListener("click", () => {
        navChatBtn.classList.add("active");
        navSettingsBtn.classList.remove("active");
        chatView.classList.add("active");
        settingsView.classList.remove("active");
    });

    navSettingsBtn.addEventListener("click", () => {
        navSettingsBtn.classList.add("active");
        navChatBtn.classList.remove("active");
        settingsView.classList.add("active");
        chatView.classList.remove("active");
    });
}

function setupSettings() {
    document.getElementById("saveApiBtn").addEventListener("click", () => {
        const key = document.getElementById("apiKeyInput").value.trim();
        localStorage.setItem("star_gemini_key", key);
        const note = document.getElementById("apiSaveMsg");
        note.innerText = key ? "সেভ হয়েছে!" : "খালি রাখা হয়েছে";
        setTimeout(() => (note.innerText = ""), 2500);
    });

    document.getElementById("toggleGpuGuideBtn").addEventListener("click", () => {
        document.getElementById("gpuGuideBox").classList.toggle("hidden");
    });
}

async function refreshGpuCount() {
    try {
        const res = await fetch(`${BASE_URL}/api/gpu-status`);
        const data = await res.json();
        const count = data.active_gpus || 0;
        document.getElementById("gpuCountBadge").innerText = `${count} টি GPU যুক্ত আছে`;
        document.getElementById("gpuMiniBadge").innerText = `${count} GPU`;
    } catch (_) {}
}

function appendMessage(sender, htmlContent) {
    const box = document.getElementById("chatMessages");
    const wrap = document.createElement("div");
    wrap.className = `msg ${sender === "user" ? "user-msg" : "ai-msg"}`;

    const avatar = document.createElement("div");
    avatar.className = "avatar";
    avatar.innerText = sender === "user" ? "তুমি" : "✦";

    const bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.innerHTML = htmlContent;

    wrap.appendChild(avatar);
    wrap.appendChild(bubble);
    box.appendChild(wrap);
    box.scrollTop = box.scrollHeight;
    return bubble;
}

function setupChat() {
    const form = document.getElementById("chatForm");
    const input = document.getElementById("chatInput");

    input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            form.requestSubmit();
        }
    });

    form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text) return;

        input.value = "";
        appendMessage("user", escapeHtml(text));
        await handleUserMessage(text);
    });

    document.getElementById("previewToggleBtn").addEventListener("click", () => {
        document.getElementById("chatVideoPlayer").classList.toggle("hidden");
    });
}

async function handleUserMessage(text) {
    const apiKey = (document.getElementById("apiKeyInput").value || localStorage.getItem("star_gemini_key") || "").trim();
    const sceneCount = parseInt(document.getElementById("sceneCountSelect").value, 10) || 60;

    if (!apiKey) {
        appendMessage("ai", `আগে <strong>সেটিংস</strong>-এ গিয়ে আপনার <strong>Gemini API Key</strong> দিন, তারপর আমি আইডিয়া ও স্ক্রিপ্ট বানিয়ে দেবো।`);
        return;
    }

    // ইউজার ভিডিও বানাতে চাইলে
    const wantsVideo = /ভিডিও বানা|ভিডিও তৈরি|৫ মিনিট|ভিডিও চাই|বানাও/i.test(text) && !/আইডিয়া|স্ক্রিপ্ট|গল্প/i.test(text);

    if (wantsVideo && latestScript.length > 0) {
        await startVideoPipeline(latestScript);
        return;
    }

    // ইউজার গল্প বা দীর্ঘ লেখা দিলে স্ক্রিপ্ট তৈরি
    const isStoryOrScript = text.length > 45 || /গল্প|স্ক্রিপ্ট|দৃশ্য|scene/i.test(text);

    const thinkingBubble = appendMessage("ai", isStoryOrScript
        ? `⏳ ${sceneCount}টি দৃশ্যের স্ক্রিপ্ট তৈরি করছি...`
        : `⏳ ভাইরাল আইডিয়া খুঁজছি...`);

    try {
        if (isStoryOrScript) {
            latestScript = await GeminiService.buildSceneScript(apiKey, text, sceneCount);
            thinkingBubble.innerHTML = `
                ✅ <strong>${latestScript.length}টি দৃশ্যের</strong> স্ক্রিপ্ট রেডি!<br>
                প্রথম দৃশ্য: <i>"${escapeHtml(latestScript[0]?.voice_text || "")}"</i><br><br>
                এখন লিখুন: <strong>"৫ মিনিটের ভিডিও বানাও"</strong>
            `;
        } else {
            const ideas = await GeminiService.getViralIdeas(apiKey, text);
            const chipsHtml = ideas.map((idea, idx) =>
                `<button type="button" class="idea-chip-btn" data-idea="${escapeHtml(idea)}">${idx + 1}. ${escapeHtml(idea)}</button>`
            ).join("");

            thinkingBubble.innerHTML = `
                এই ৩টা ভাইরাল আইডিয়া দেখতে পারেন—যেকোনো একটিতে ক্লিক করুন অথবা আপনার গল্প লিখে পাঠান:
                <div class="idea-chips">${chipsHtml}</div>
            `;

            thinkingBubble.querySelectorAll(".idea-chip-btn").forEach((btn) => {
                btn.addEventListener("click", async () => {
                    const chosenIdea = btn.getAttribute("data-idea");
                    appendMessage("user", `এই আইডিয়ায় স্ক্রিপ্ট বানাও: ${escapeHtml(chosenIdea)}`);
                    await handleUserMessage(`স্ক্রিপ্ট বানাও: ${chosenIdea}`);
                });
            });
        }
    } catch (err) {
        thinkingBubble.innerHTML = `❌ সমস্যা হয়েছে: ${escapeHtml(err.message)}`;
    }
}

async function startVideoPipeline(scenes) {
    const banner = document.getElementById("liveVideoBar");
    const progressBox = document.getElementById("progressBox");
    const readyBox = document.getElementById("readyDownloadBox");

    banner.classList.remove("hidden");
    progressBox.classList.remove("hidden");
    readyBox.classList.add("hidden");

    document.getElementById("progressCountText").innerText = `০/${scenes.length}টা ভিডিও হইছে...`;
    document.getElementById("progressEtaText").innerText = "শুরু হচ্ছে...";
    document.getElementById("progressBarFill").style.width = "0%";

    appendMessage("ai", `🎬 ঠিক আছে! <strong>${scenes.length}টা</strong> ছোট ক্লিপের কাজ Queue-এ পাঠানো হচ্ছে। যুক্ত থাকা ফ্রি GPU দিয়ে ভিডিও বানানো শুরু করছি...`);

    try {
        const res = await fetch(`${BASE_URL}/api/create-job`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                scenes,
                audioConfig: VoiceService.getConfig()
            })
        });
        const data = await res.json();
        activeJobId = data.jobId;
        jobStartTime = Date.now();

        if (pollTimer) clearInterval(pollTimer);
        pollTimer = setInterval(() => pollJobStatus(activeJobId, scenes.length), 5000);
    } catch (err) {
        appendMessage("ai", `❌ সার্ভার কানেকশনে সমস্যা: ${escapeHtml(err.message)}`);
    }
}

async function pollJobStatus(jobId, total) {
    try {
        const res = await fetch(`${BASE_URL}/api/job-status/${jobId}`);
        const st = await res.json();

        const done = st.completed_scenes || 0;
        const pct = Math.round((done / total) * 100);

        document.getElementById("progressBarFill").style.width = `${pct}%`;
        document.getElementById("progressCountText").innerText = `${done}/${total}টা ভিডিও হইছে...`;

        if (done > 0 && done < total) {
            const elapsedSec = (Date.now() - jobStartTime) / 1000;
            const perClip = elapsedSec / done;
            const remMin = Math.max(1, Math.ceil(((total - done) * perClip) / 60));
            document.getElementById("progressEtaText").innerText = `${remMin} মিনিট বাকি`;
        }

        if (st.state === "processing_videos") {
            document.getElementById("progressSubText").innerText = `চালু GPU: ${st.active_gpus}টি | Wan 2.1 দিয়ে ক্লিপ তৈরি হচ্ছে...`;
        } else if (st.state === "merging") {
            document.getElementById("progressSubText").innerText = "Edge TTS ভয়েস + মিউজিক + সব ক্লিপ একসাথে জোড়া লাগানো হচ্ছে...";
            document.getElementById("progressEtaText").innerText = "প্রায় শেষ...";
        } else if (st.state === "completed") {
            clearInterval(pollTimer);
            document.getElementById("progressBox").classList.add("hidden");
            document.getElementById("readyDownloadBox").classList.remove("hidden");

            const url = `${BASE_URL}${st.video_url}`;
            document.getElementById("chatVideoPlayer").src = url;
            document.getElementById("downloadVideoLink").href = url;
            appendMessage("ai", `🎉 আপনার ভিডিও একদম রেডি! নিচে <strong>ডাউনলোড করো</strong> বাটন থেকে ডাউনলোড করতে পারেন।`);
        }
    } catch (_) {}
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}
