const GeminiBrain = {
    async requestModel(apiKey, model, prompt, jsonMode = false, history = []) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const contents = [];

        history.slice(-8).forEach((item) => {
            contents.push({
                role: item.role === "user" ? "user" : "model",
                parts: [{ text: item.text }]
            });
        });

        contents.push({
            role: "user",
            parts: [{ text: prompt }]
        });

        const body = {
            contents,
            generationConfig: { temperature: 0.7 }
        };

        if (jsonMode) {
            body.generationConfig.responseMimeType = "application/json";
        }

        const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body)
        });

        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error?.message || "Gemini API এরর হয়েছে");
        }

        const data = await res.json();
        return data.candidates[0].content.parts[0].text;
    },

    // সাধারণ চ্যাট ও প্ল্যান আলোচনা (মস্তিষ্ক)
    async chatWithBrain(apiKey, userMessage, history) {
        const prompt = `তুমি Star Video AI-এর মূল মস্তিষ্ক ও ভিডিও প্রোডাকশন সহকারী। ইউজারের সাথে স্বাভাবিক বাংলায় কথা বলো, গল্প বা আইডিয়া বের করে দাও, এবং ভিডিও বানানোর প্ল্যান সাজাও। যখন ইউজার গল্প পেলে ভিডিও বানাতে চাইবে, তখন তাকে বলো সে যেন ভিডিওর সময় (যেমন ১ মিনিট, ২ মিনিট, ৫ মিনিট বা ৩০ সেকেন্ড) বলে দেয়।

ইউজার বলেছে: "${userMessage}"`;

        try {
            return await this.requestModel(apiKey, "gemini-3.8-flash", prompt, false, history);
        } catch (_) {
            return await this.requestModel(apiKey, "gemini-2.5-flash", prompt, false, history);
        }
    },

    // গল্প ও নির্দিষ্ট সময়ের (সেকেন্ড) ওপর ভিত্তি করে প্ল্যান + ৫-সেকেন্ড সিন স্ক্রিপ্ট তৈরি
    async createPlanAndScript(apiKey, storyContext, durationSeconds, history) {
        const sceneCount = Math.max(1, Math.round(durationSeconds / 5));

        const prompt = `তুমি একজন প্রফেশনাল ভিডিও ডিরেক্টর। নিচের গল্প/বিষয়ের ওপর ভিত্তি করে একটি সম্পূর্ণ ভিডিও প্ল্যান এবং ঠিক ${sceneCount}টি দৃশ্যের (প্রতিটি দৃশ্য ৫ সেকেন্ড, মোট ${durationSeconds} সেকেন্ড) স্ক্রিপ্ট তৈরি করো।

গল্প/বিষয়: "${storyContext}"

নিচের JSON ফরম্যাটে উত্তর দাও:
{
  "title": "ভিডিওর সংক্ষিপ্ত শিরোনাম (বাংলায়)",
  "plan_summary": "ভিডিওর প্ল্যানের সারসংক্ষেপ (২-৩ বাক্যে বাংলায়)",
  "scenes": [
    {
      "scene_number": 1,
      "visual_prompt": "ইংরেজিতে বিস্তারিত ভিডিও প্রম্পট (Wan 2.1 AI মডেলের জন্য)",
      "voice_text": "বাংলায় ভয়েস লাইন (৫ সেকেন্ডে বলা যায় এমন সংক্ষিপ্ত বাক্য)",
      "sfx": "cow | bird | wind | village | none"
    }
  ]
}
অবশ্যই ঠিক ${sceneCount}টি সিন রাখতে হবে।`;

        try {
            const raw = await this.requestModel(apiKey, "gemini-3.8-flash", prompt, true, history);
            return JSON.parse(raw);
        } catch (_) {
            const raw = await this.requestModel(apiKey, "gemini-2.5-flash", prompt, true, history);
            return JSON.parse(raw);
        }
    },

    // সবশেষে Gemini API দিয়ে ভিডিও ঠিক আছে কি না চেক করা
    async verifyFinalVideo(apiKey, planTitle, expectedScenes, completedScenes, mergedDurationSec, expectedDurationSec) {
        const prompt = `তুমি ভিডিও কোয়ালিটি ইন্সপেক্টর। নিচের রিপোর্ট যাচাই করে বলো ভিডিওটি ঠিক আছে কি না:
- শিরোনাম: "${planTitle}"
- প্রয়োজনীয় সিন: ${expectedScenes}টি | তৈরি হওয়া সিন: ${completedScenes}টি
- প্রত্যাশিত দৈর্ঘ্য: ${expectedDurationSec} সেকেন্ড | তৈরি হওয়া দৈর্ঘ্য: ${mergedDurationSec} সেকেন্ড

শুধুমাত্র JSON দাও:
{"ok": true বা false, "reason": "সংক্ষিপ্ত বাংলা কারণ"}`;

        try {
            const raw = await this.requestModel(apiKey, "gemini-3.5-flash-lite", prompt, true, []);
            return JSON.parse(raw);
        } catch (_) {
            const isOk = completedScenes === expectedScenes && mergedDurationSec > 0;
            return {
                ok: isOk,
                reason: isOk ? "সব ক্লিপ ও অডিও ঠিকভাবে যুক্ত হয়েছে।" : "কিছু সিন বা অডিও দৈর্ঘ্যে অসামঞ্জস্য রয়েছে।"
            };
        }
    }
};
