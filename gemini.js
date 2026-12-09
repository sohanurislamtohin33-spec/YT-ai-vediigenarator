const GeminiService = {
    async callGemini(apiKey, model, prompt, jsonMode = false) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const body = {
            contents: [{ parts: [{ text: prompt }] }],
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
            throw new Error(err.error?.message || "Gemini API কল ব্যর্থ হয়েছে");
        }

        const data = await res.json();
        return data.candidates[0].content.parts[0].text;
    },

    async generateIdeas(apiKey, topic) {
        const prompt = `বাংলাদেশের গ্রামীণ ইউটিউব দর্শকদের জন্য "${topic}" বিষয়ে ৩টি ভাইরাল ভিডিও আইডিয়ার শিরোনাম দাও।
উদাহরণ: "১ লাখ টাকায় গরুর খামার শুরু করার ৫টা উপায়"
শুধুমাত্র ৩টি স্ট্রিংয়ের JSON Array দাও: ["আইডিয়া ১", "আইডিয়া ২", "আইডিয়া ৩"]`;

        try {
            const raw = await this.callGemini(apiKey, "gemini-3.5-flash-lite", prompt, true);
            return JSON.parse(raw);
        } catch (_) {
            const raw = await this.callGemini(apiKey, "gemini-2.5-flash", prompt, true);
            return JSON.parse(raw);
        }
    },

    async generateScenes(apiKey, storyText, sceneCount) {
        const prompt = `নিচের গল্প/বিষয়ের ওপর ঠিক ${sceneCount}টি দৃশ্যের (Scene) স্ক্রিপ্ট তৈরি করো। প্রতিটি দৃশ্য ৫ সেকেন্ডের ভিডিও ক্লিপের জন্য।

গল্প: "${storyText}"

প্রতিটি দৃশ্যের অবজেক্টে থাকবে:
- "scene_number": 1 থেকে ${sceneCount}
- "visual_prompt": ইংরেজিতে বিস্তারিত দৃশ্য বর্ণনা (Wan 2.1 ভিডিও মডেলের জন্য)
- "voice_text": বাংলায় ভয়েস টেক্সট (৫ সেকেন্ডে বলা যায় এমন সংক্ষিপ্ত ও স্পষ্ট বাংলা)
- "sfx": "cow", "bird", "wind", "village", অথবা "none"

অবশ্যই ঠিক ${sceneCount}টি অবজেক্টের JSON Array রিটার্ন করো।`;

        try {
            const raw = await this.callGemini(apiKey, "gemini-3.8-flash", prompt, true);
            return JSON.parse(raw);
        } catch (_) {
            const raw = await this.callGemini(apiKey, "gemini-2.5-flash", prompt, true);
            return JSON.parse(raw);
        }
    }
};
