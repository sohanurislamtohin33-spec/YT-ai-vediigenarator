const API_ORIGIN = window.location.origin;
const DB_NAME = "StarVideoAI_BrowserDB";
const DB_VERSION = 1;

let dbInstance = null;
let chatHistory = [];
let currentPlan = null; // { title, plan_summary, durationSeconds, scenes }
let activePoll = null;
let renderStartMs = null;

document.addEventListener("DOMContentLoaded", async () => {
    document.getElementById("workerConnectUrl").innerText = API_ORIGIN;

    const savedKey = localStorage.getItem("star_gemini_api_key") || "";
    document.getElementById("settingsApiKey").value = savedKey;

    dbInstance = await openBrowserDB();
    await loadSavedChatsFromDB();
    await renderSavedVideosList();

    setupHomeTabs();
    setupSettingsEvents();
    setupChatEvents();
    checkGpus();
    setInterval(checkGpus, 5000);
});

// ফোনের ব্রাউজার ডেটাবেস (IndexedDB) সেটআপ
function openBrowserDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains("chats")) {
                db.createObjectStore("chats", { keyPath: "id", autoIncrement: true });
            }
            if (!db.objectStoreNames.contains("videos")) {
                db.createObjectStore("videos", { keyPath: "id", autoIncrement: true });
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

function saveChatToDB(role, text, planData = null) {
    if (!dbInstance) return;
    const tx = dbInstance.transaction("chats", "readwrite");
    tx.objectStore("chats").add({
        role,
        text,
        planData,
        createdAt: Date.now()
    });
}

function loadSavedChatsFromDB() {
    return new Promise((resolve) => {
        if (!dbInstance) return resolve();
        const tx = dbInstance.transaction("chats", "readonly");
        const req = tx.objectStore("chats").getAll();
        req.onsuccess = () => {
            const rows = req.result || [];
            if (rows.length === 0) {
                const welcome = "নমস্কার! আমি **Star Video AI**। যেকোনো কথা বলুন, নতুন গল্প চান, অথবা বলুন কত সময়ের ভিডিও বানাতে চান—আমি আগে প্ল্যান ও স্ক্রিপ্ট বানাবো, তারপর GPU দিয়ে ভিডিও বানিয়ে চেক করে চ্যাটের নিচে জমা রাখবো।";
                appendBubble("ai", welcome);
            } else {
                rows.forEach((r) => {
                    chatHistory.push({ role: r.role, text: r.text });
                    if (r.planData) currentPlan = r.planData;
                    appendBubble(r.role, r.text, r.planData, false);
                });
            }
            resolve();
        };
    });
}

function saveVideoBlobToDB(title, durationSec, blob) {
    return new Promise((resolve, reject) => {
        if (!dbInstance) return resolve();
        const tx = dbInstance.transaction("videos", "readwrite");
        const req = tx.objectStore("videos").add({
            title,
            durationSec,
            blob,
            createdAt: Date.now()
        });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

function getAllVideosFromDB() {
    return new Promise((resolve) => {
        if (!dbInstance) return resolve([]);
        const tx = dbInstance.transaction("videos", "readonly");
        const req = tx.objectStore("videos").getAll();
        req.onsuccess = () => resolve((req.result || []).reverse());
    });
}

function deleteVideoFromDB(id) {
    return new Promise((resolve) => {
        if (!dbInstance) return resolve();
        const tx = dbInstance.transaction("videos", "readwrite");
        const req = tx.objectStore("videos").delete(id);
        req.onsuccess = () => resolve();
    });
}

async function renderSavedVideosList() {
    const listEl = document.getElementById("savedVideosList");
    const countEl = document.getElementById("savedVideosCount");
    const items = await getAllVideosFromDB();

    countEl.innerText = `${items.length} টি`;
    listEl.innerHTML = "";

    if (items.length === 0) {
        listEl.innerHTML = `<div class="empty-videos-note">এখনো কোনো ভিডিও সেভ হয়নি। চ্যাটে গল্প ও সময় বলে ভিডিও বানালে এখানে জমা থাকবে।</div>`;
        return;
    }

    items.forEach((vid) => {
        const url = URL.createObjectURL(vid.blob);
        const card = document.createElement("div");
        card.className = "video-item-card";
        card.innerHTML = `
            <video src="${url}" controls playsinline></video>
            <div class="video-item-title">${esc(vid.title)}</div>
            <div class="video-item-meta">দৈর্ঘ্য: ~${vid.durationSec}s • ব্রাউজার ডেটাবেসে সংরক্ষিত</div>
            <div class="video-item-actions">
                <a href="${url}" download="${esc(vid.title)}.mp4" class="save-dl-btn">⬇️ ডাউনলোড</a>
                <button type="button" class="del-vid-btn" data-id="${vid.id}">মুছুন</button>
            </div>
        `;
        card.querySelector(".del-vid-btn").addEventListener("click", async () => {
            await deleteVideoFromDB(vid.id);
            URL.revokeObjectURL(url);
            await renderSavedVideosList();
        });
        listEl.appendChild(card);
    });
}

// হোম পেইজের ২টি ট্যাব
function setupHomeTabs() {
    const tabChat = document.getElementById("homeTabChat");
    const tabSettings = document.getElementById("homeTabSettings");
    const panelChat = document.getElementById("panelChat");
    const panelSettings = document.getElementById("panelSettings");

    tabChat.addEventListener("click", () => {
        tabChat.classList.add("active");
        tabSettings.classList.remove("active");
        panelChat.classList.add("active");
        panelSettings.classList.remove("active");
    });

    tabSettings.addEventListener("click", () => {
        tabSettings.classList.add("active");
        tabChat.classList.remove("active");
        panelSettings.classList.add("active");
        panelChat.classList.remove("active");
    });
}

function setupSettingsEvents() {
    document.getElementById("saveApiKeyBtn").addEventListener("click", () => {
        const val = document.getElementById("settingsApiKey").value.trim();
        localStorage.setItem("star_gemini_api_key", val);
        document.getElementById("apiFeedback").innerText = val ? "✅ Gemini API Key সেভ হয়েছে!" : "API Key খালি করা হয়েছে।";
        setTimeout(() => (document.getElementById("apiFeedback").innerText = ""), 2500);
    });

    document.getElementById("clearApiKeyBtn").addEventListener("click", () => {
        document.getElementById("settingsApiKey").value = "";
        localStorage.removeItem("star_gemini_api_key");
        document.getElementById("apiFeedback").innerText = "API Key মুছে ফেলা হয়েছে।";
    });

    document.getElementById("addGpuToggleBtn").addEventListener("click", () => {
        document.getElementById("gpuInstructionsBox").classList.toggle("hidden");
    });

    document.getElementById("clearHistoryBtn").addEventListener("click", async () => {
        if (!confirm("চ্যাট ও ব্রাউজারে সেভ থাকা সব ভিডিও মুছে ফেলতে চান?")) return;
        const tx = dbInstance.transaction(["chats", "videos"], "readwrite");
        tx.objectStore("chats").clear();
        tx.objectStore("videos").clear();
        tx.oncomplete = async () => {
            chatHistory = [];
            currentPlan = null;
            document.getElementById("chatStream").innerHTML = "";
            appendBubble("ai", "চ্যাট ও ব্রাউজার ডেটা পরিষ্কার করা হয়েছে। নতুন করে কথা বলুন!");
            await renderSavedVideosList();
        };
    });
}

async function checkGpus() {
    try {
        const res = await fetch(`${API_ORIGIN}/api/gpu-status`);
        const d = await res.json();
        const n = d.active_gpus || 0;
        document.getElementById("headerGpuBadge").innerText = `${n} GPU`;
        document.getElementById("settingsGpuBadge").innerText = `${n} GPU যুক্ত`;
    } catch (_) {}
}

function appendBubble(role, text, planData = null, persist = true) {
    const stream = document.getElementById("chatStream");
    const row = document.createElement("div");
    row.className = `bubble-row ${role}`;

    const box = document.createElement("div");
    box.className = "bubble-box";
    box.innerHTML = formatSimpleText(text);

    if (planData && planData.scenes && planData.scenes.length > 0) {
        const summary = document.createElement("div");
        summary.className = "plan-summary-box";
        summary.innerHTML = `
            <strong>📋 প্ল্যান:</strong> ${esc(planData.title)} (${planData.durationSeconds}s / ${planData.scenes.length} সিন)<br>
            <span>${esc(planData.plan_summary)}</span><br>
            <button type="button" class="run-plan-btn">🚀 এই প্ল্যানে ভিডিও বানাও</button>
        `;
        summary.querySelector(".run-plan-btn").addEventListener("click", () => {
            executeVideoPlan(planData);
        });
        box.appendChild(summary);
    }

    row.appendChild(box);
    stream.appendChild(row);
    document.getElementById("chatScrollArea").scrollTop = document.getElementById("chatScrollArea").scrollHeight;

    if (persist) {
        chatHistory.push({ role, text });
        saveChatToDB(role, text, planData);
    }
}

function setupChatEvents() {
    const form = document.getElementById("chatComposerForm");
    const input = document.getElementById("chatPromptInput");

    input.addEventListener("input", () => {
        input.style.height = "auto";
        input.style.height = `${Math.min(input.scrollHeight, 90)}px`;
    });

    input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            form.requestSubmit();
        }
    });

    form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const msg = input.value.trim();
        if (!msg) return;
        input.value = "";
        input.style.height = "auto";
        await onUserMessage(msg);
    });

    document.getElementById("btnAskStory").addEventListener("click", async () => {
        const topic = input.value.trim() || "গ্রামের এক পরিশ্রমী মানুষের সফলতার গল্প দাও";
        input.value = "";
        await onUserMessage(topic);
    });

    document.getElementById("btnMakeVideo").addEventListener("click", async () => {
        const custom = input.value.trim();
        input.value = "";
        await onUserMessage(custom || "এই গল্পের ওপর ভিডিও বানাও");
    });
}

// মেসেজ থেকে সময়ের নির্দেশ (যেমন: 30s, 2 মিনিট, 5m) বের করা
function extractDurationSeconds(text) {
    const minMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:মিনিট|min|m\b)/i);
    if (minMatch) {
        return Math.max(5, Math.min(1800, Math.round(parseFloat(minMatch[1]) * 60)));
    }
    const secMatch = text.match(/(\d+)\s*(?:সেকেন্ড|sec|s\b)/i);
    if (secMatch) {
        return Math.max(5, Math.min(1800, parseInt(secMatch[1], 10)));
    }
    return null;
}

async function onUserMessage(userText) {
    appendBubble("user", userText);

    const apiKey = (document.getElementById("settingsApiKey").value || localStorage.getItem("star_gemini_api_key") || "").trim();
    if (!apiKey) {
        appendBubble("ai", "আগে **সেটিংস** ট্যাবে গিয়ে আপনার **Gemini API Key** অ্যাড করুন, তারপর আমি গল্প, প্ল্যান আর ভিডিও নিয়ে কাজ শুরু করবো।");
        return;
    }

    const askedSeconds = extractDurationSeconds(userText);
    const wantsVideoCreation = Boolean(askedSeconds) || /(ভিডিও বানা|ভিডিও তৈরি|বানাও|রেন্ডার|তৈরি করো)/i.test(userText);

    try {
        if (wantsVideoCreation) {
            const targetSec = askedSeconds || currentPlan?.durationSeconds || 30;
            const storyBase = currentPlan?.plan_summary ||
                chatHistory.slice(-5).map((m) => `${m.role}: ${m.text}`).join("\n");

            appendBubble("ai", `🧠 আগে ভালো করে **প্ল্যান ও স্ক্রিপ্ট** তৈরি করছি (${targetSec} সেকেন্ডের জন্য)...`);
            const planJson = await GeminiBrain.createPlanAndScript(apiKey, storyBase, targetSec, chatHistory);

            currentPlan = {
                title: planJson.title || "Star Video",
                plan_summary: planJson.plan_summary || userText,
                durationSeconds: targetSec,
                scenes: planJson.scenes || []
            };

            const replyText = `✅ **প্ল্যান ও স্ক্রিপ্ট রেডি!**\nশিরোনাম: **${currentPlan.title}** (${currentPlan.durationSeconds}s, ${currentPlan.scenes.length}টি সিন)। এখন GPU দিয়ে ভিডিও বানানো শুরু করছি...`;
            appendBubble("ai", replyText, currentPlan);
            await executeVideoPlan(currentPlan);
        } else {
            const reply = await GeminiBrain.chatWithBrain(apiKey, userText, chatHistory);
            appendBubble("ai", reply);
        }
    } catch (err) {
        appendBubble("ai", `❌ সমস্যা হয়েছে: ${err.message}`);
    }
}

async function executeVideoPlan(plan) {
    if (!plan || !plan.scenes || plan.scenes.length === 0) {
        appendBubble("ai", "আগে একটি গল্প বা বিষয় বলুন, তাহলে আমি প্ল্যান বানিয়ে ভিডিও শুরু করবো।");
        return;
    }

    const card = document.getElementById("pipelineCard");
    card.classList.remove("hidden");
    document.getElementById("pipelineStageLabel").innerText = "GPU দিয়ে ক্লিপ বানানো হচ্ছে...";
    document.getElementById("pipelineTimeLabel").innerText = `0/${plan.scenes.length}`;
    document.getElementById("pipelineMeterFill").style.width = "0%";
    document.getElementById("pipelineDetailText").innerText = "Queue-এ কাজ পাঠানো হচ্ছে...";

    try {
        const res = await fetch(`${API_ORIGIN}/api/create-job`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                scenes: plan.scenes,
                audioConfig: VoiceService.getSettings()
            })
        });
        const data = await res.json();
        renderStartMs = Date.now();

        if (activePoll) clearInterval(activePoll);
        activePoll = setInterval(() => monitorJob(data.jobId, plan), 4000);
    } catch (err) {
        appendBubble("ai", `❌ সার্ভার কানেকশন এরর: ${err.message}`);
    }
}

async function monitorJob(jobId, plan, isFixAttempt = false) {
    try {
        const res = await fetch(`${API_ORIGIN}/api/job-status/${jobId}`);
        const st = await res.json();

        const total = plan.scenes.length;
        const done = st.completed_scenes || 0;
        const pct = Math.round((done / total) * 100);

        document.getElementById("pipelineMeterFill").style.width = `${pct}%`;
        document.getElementById("pipelineTimeLabel").innerText = `${done}/${total}`;

        if (st.state === "processing_videos") {
            document.getElementById("pipelineStageLabel").innerText = isFixAttempt ? "ফ্রি GPU দিয়ে ফিক্সিং চলছে..." : "ফ্রি GPU দিয়ে ভিডিও বানানো হচ্ছে...";
            document.getElementById("pipelineDetailText").innerText = `সক্রিয় GPU: ${st.active_gpus}টি | ${done}/${total} ক্লিপ সম্পন্ন`;
        } else if (st.state === "merging") {
            document.getElementById("pipelineStageLabel").innerText = "সব ক্লিপ একত্র (Merge) করা হচ্ছে...";
            document.getElementById("pipelineDetailText").innerText = "Edge TTS ভয়েস + মিউজিক + সব সিন জোড়া লাগানো হচ্ছে...";
        } else if (st.state === "completed" && st.video_url) {
            clearInterval(activePoll);
            document.getElementById("pipelineStageLabel").innerText = "Gemini API ভিডিও চেক করছে...";
            document.getElementById("pipelineDetailText").innerText = "ভিডিও ঠিক আছে কি না যাচাই করা হচ্ছে...";

            const apiKey = (document.getElementById("settingsApiKey").value || localStorage.getItem("star_gemini_api_key") || "").trim();
            const qaResult = await GeminiBrain.verifyFinalVideo(
                apiKey,
                plan.title,
                total,
                done,
                done * 5,
                plan.durationSeconds
            );

            // ঠিক না থাকলে অটো পুনরায় জোড়া লাগানো/ঠিক করার ধাপ
            if (!qaResult.ok && !isFixAttempt) {
                appendBubble("ai", `⚠️ Gemini চেক করে দেখেছে: ${qaResult.reason} — ঠিক করার চেষ্টা করছি...`);
                await fetch(`${API_ORIGIN}/api/remerge-job/${jobId}`, { method: "POST" }).catch(() => {});
                activePoll = setInterval(() => monitorJob(jobId, plan, true), 4000);
                return;
            }

            const videoResp = await fetch(`${API_ORIGIN}${st.video_url}`);
            const videoBlob = await videoResp.blob();
            await saveVideoBlobToDB(plan.title, done * 5, videoBlob);
            await renderSavedVideosList();

            document.getElementById("pipelineCard").classList.add("hidden");
            appendBubble("ai", `✅ **ভিডিও চেক সম্পন্ন ও ঠিক আছে!** (${qaResult.reason})\nভিডিওটি নিচে **সংরক্ষিত ভিডিওসমূহ**-এ জমা রাখা হয়েছে।`);
        }
    } catch (_) {}
}

function formatSimpleText(raw) {
    return esc(raw)
        .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
        .replace(/\n/g, "<br>");
}

function esc(str) {
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}
