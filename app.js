const SERVER_URL = window.location.origin;
let currentScenes = [];
let currentJobId = null;
let statusTimer = null;
let startedAt = null;

document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("serverEndpointText").innerText = SERVER_URL;
    const savedKey = localStorage.getItem("star_video_api_key") || "";
    document.getElementById("apiKeyInput").value = savedKey;

    bindTabs();
    bindSettings();
    bindChat();
    pollGpu();
    setInterval(pollGpu, 5000);
});

function switchTab(target) {
    const isChat = target === "chat";
    document.getElementById("tabChat").classList.toggle("active", isChat);
    document.getElementById("tabSettings").classList.toggle("active", !isChat);
    document.getElementById("bottomChatBtn").classList.toggle("active", isChat);
    document.getElementById("bottomSettingsBtn").classList.toggle("active", !isChat);
}

function bindTabs() {
    document.getElementById("bottomChatBtn").addEventListener("click", () => switchTab("chat"));
    document.getElementById("bottomSettingsBtn").addEventListener("click", () => switchTab("settings"));
}

function bindSettings() {
    document.getElementById("saveKeyBtn").addEventListener("click", () => {
        const k = document.getElementById("apiKeyInput").value.trim();
        localStorage.setItem("star_video_api_key", k);
        const el = document.getElementById("keyStatus");
        el.innerText = k ? "সেভ হয়েছে!" : "খালি করা হয়েছে";
        setTimeout(() => (el.innerText = ""), 2500);
    });

    document.getElementById("gpuHelpBtn").addEventListener("click", () => {
        document.getElementById("gpuHelpBox").classList.toggle("hidden");
    });
}

async function pollGpu() {
    try {
        const res = await fetch(`${SERVER_URL}/api/gpu-status`);
        const d = await res.json();
        const n = d.active_gpus || 0;
        document.getElementById("topGpuTag").innerText = `${n} GPU`;
        document.getElementById("settingsGpuCount").innerText = `${n} টি GPU চালু`;
    } catch (_) {}
}

function addChatBubble(role, html) {
    const list = document.getElementById("messagesList");
    const row = document.createElement("div");
    row.className = `msg-row ${role}`;

    const bubble = document.createElement("div");
    bubble.className = "msg-bubble";
    bubble.innerHTML = html;

    row.appendChild(bubble);
    list.appendChild(row);
    list.scrollTop = list.scrollHeight;
    return bubble;
}

function bindChat() {
    const form = document.getElementById("messageForm");
    const input = document.getElementById("messageInput");

    input.addEventListener("input", () => {
        input.style.height = "auto";
        input.style.height = `${Math.min(input.scrollHeight, 96)}px`;
    });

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
        input.style.height = "auto";
        addChatBubble("user", esc(text));
        await processUserInput(text);
    });

    const sendIdeaPrompt = () => {
        const topic = input.value.trim() || "গরুর খামার নিয়ে ভিডিও বানাতে চাই";
        input.value = "";
        addChatBubble("user", esc(topic));
        processUserInput(topic);
    };

    document.getElementById("quickIdeaBtn").addEventListener("click", sendIdeaPrompt);
    document.getElementById("ideaShortcutBtn").addEventListener("click", sendIdeaPrompt);

    document.getElementById("scriptShortcutBtn").addEventListener("click", () => {
        const baseText = input.value.trim();
        if (!baseText) {
            addChatBubble("ai", `আগে মেসেজ বক্সে আপনার <strong>গল্প বা আইডিয়া</strong> লিখুন, তারপর 🎬 চাপুন।`);
            return;
        }
        input.value = "";
        addChatBubble("user", `স্ক্রিপ্ট বানাও: ${esc(baseText)}`);
        processUserInput(`স্ক্রিপ্ট বানাও: ${baseText}`);
    });

    document.getElementById("togglePreviewBtn").addEventListener("click", () => {
        document.getElementById("resultVideo").classList.toggle("hidden");
    });
}

async function processUserInput(text) {
    const apiKey = (document.getElementById("apiKeyInput").value || localStorage.getItem("star_video_api_key") || "").trim();
    const sceneCount = parseInt(document.getElementById("durationSelect").value, 10) || 60;
    const durationLabel = document.getElementById("durationSelect").selectedOptions[0]?.text || "5m";

    if (!apiKey) {
        addChatBubble("ai", `আগে <strong>Settings</strong> ট্যাবে গিয়ে আপনার <strong>Gemini API Key</strong> দিন।`);
        return;
    }

    const wantRender = /(ভিডিও বানা|ভিডিও তৈরি|বানাও|রেন্ডার|তৈরি করো)/i.test(text) && !/(আইডিয়া|স্ক্রিপ্ট|গল্প)/i.test(text);
    if (wantRender && currentScenes.length > 0) {
        await startRenderJob(currentScenes);
        return;
    }

    const wantScript = text.length > 42 || /(স্ক্রিপ্ট|গল্প|দৃশ্য|scene)/i.test(text);
    const loadingBubble = addChatBubble("ai", wantScript
        ? `⏳ <strong>${durationLabel}</strong> (${sceneCount}টি ক্লিপ)-এর স্ক্রিপ্ট তৈরি হচ্ছে...`
        : `⏳ ৩টি ভাইরাল আইডিয়া তৈরি হচ্ছে...`);

    try {
        if (wantScript) {
            currentScenes = await GeminiService.generateScenes(apiKey, text, sceneCount);
            loadingBubble.innerHTML = `
                ✅ <strong>${currentScenes.length}টি দৃশ্যের</strong> (${durationLabel}) স্ক্রিপ্ট রেডি!<br>
                দৃশ্য ১: <i>"${esc(currentScenes[0]?.voice_text || "")}"</i><br>
                <button type="button" class="make-video-inline-btn" id="inlineMakeVideoBtn">🎬 এখনই ভিডিও বানাও</button>
            `;
            loadingBubble.querySelector("#inlineMakeVideoBtn")?.addEventListener("click", () => {
                startRenderJob(currentScenes);
            });
        } else {
            const ideas = await GeminiService.generateIdeas(apiKey, text);
            const btns = ideas.map((idea, i) =>
                `<button type="button" class="idea-btn" data-val="${esc(idea)}">${i + 1}. ${esc(idea)}</button>`
            ).join("");

            loadingBubble.innerHTML = `
                ৩টি ভাইরাল আইডিয়া—যেকোনো একটিতে চাপ দিন অথবা আপনার গল্প লিখুন:
                <div class="idea-list">${btns}</div>
            `;

            loadingBubble.querySelectorAll(".idea-btn").forEach((b) => {
                b.addEventListener("click", () => {
                    const picked = b.getAttribute("data-val");
                    addChatBubble("user", `স্ক্রিপ্ট বানাও: ${esc(picked)}`);
                    processUserInput(`স্ক্রিপ্ট বানাও: ${picked}`);
                });
            });
        }
    } catch (err) {
        loadingBubble.innerHTML = `❌ এরর: ${esc(err.message)}`;
    }
}

async function startRenderJob(scenes) {
    document.getElementById("videoBanner").classList.remove("hidden");
    document.getElementById("liveProgressBox").classList.remove("hidden");
    document.getElementById("liveReadyBox").classList.add("hidden");

    document.getElementById("liveCountText").innerText = `0/${scenes.length}টা ভিডিও হইছে...`;
    document.getElementById("liveEtaText").innerText = "শুরু হচ্ছে...";
    document.getElementById("liveBarFill").style.width = "0%";

    addChatBubble("ai", `🎬 <strong>${scenes.length}টা</strong> ৫-সেকেন্ড ক্লিপের কাজ Queue-এ পাঠানো হচ্ছে...`);

    try {
        const res = await fetch(`${SERVER_URL}/api/create-job`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                scenes,
                audioConfig: VoiceService.getConfig()
            })
        });
        const data = await res.json();
        currentJobId = data.jobId;
        startedAt = Date.now();

        if (statusTimer) clearInterval(statusTimer);
        statusTimer = setInterval(() => checkProgress(currentJobId, scenes.length), 5000);
    } catch (err) {
        addChatBubble("ai", `❌ সার্ভার এরর: ${esc(err.message)}`);
    }
}

async function checkProgress(jobId, total) {
    try {
        const res = await fetch(`${SERVER_URL}/api/job-status/${jobId}`);
        const st = await res.json();

        const done = st.completed_scenes || 0;
        const pct = Math.round((done / total) * 100);

        document.getElementById("liveBarFill").style.width = `${pct}%`;
        document.getElementById("liveCountText").innerText = `${done}/${total}টা ভিডিও হইছে...`;

        if (done > 0 && done < total) {
            const sec = (Date.now() - startedAt) / 1000;
            const remMin = Math.max(1, Math.ceil(((total - done) * (sec / done)) / 60));
            document.getElementById("liveEtaText").innerText = `${remMin} মিনিট বাকি`;
        }

        if (st.state === "processing_videos") {
            document.getElementById("liveSubText").innerText = `চালু GPU: ${st.active_gpus}টি | Wan 2.1 ক্লিপ বানাচ্ছে...`;
        } else if (st.state === "merging") {
            document.getElementById("liveSubText").innerText = "Edge TTS ভয়েস + মিউজিক + সব ক্লিপ জোড়া লাগানো হচ্ছে...";
            document.getElementById("liveEtaText").innerText = "প্রায় শেষ...";
        } else if (st.state === "completed") {
            clearInterval(statusTimer);
            document.getElementById("liveProgressBox").classList.add("hidden");
            document.getElementById("liveReadyBox").classList.remove("hidden");

            const videoUrl = `${SERVER_URL}${st.video_url}`;
            document.getElementById("resultVideo").src = videoUrl;
            document.getElementById("downloadFinalBtn").href = videoUrl;
            addChatBubble("ai", `🎉 আপনার ভিডিও রেডি! নিচের <strong>ডাউনলোড করো</strong> বাটনে চাপ দিন।`);
        }
    } catch (_) {}
}

function esc(s) {
    return String(s)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}
