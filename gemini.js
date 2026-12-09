const GeminiService = {
    async callModel(apiKey, model, prompt, jsonMode = false) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const payload = {
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.7 }
        };
        if (jsonMode) {
            payload.generationConfig.responseMimeType = "application/json";
        }

        const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
        });

        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error?.message || "Gemini API এরর হয়েছে");
        }

        const data = await res.json();
        return data.candidates[0].content.parts[0].text;
    },

    async getViralIdeas(apiKey, topic) {
        const prompt = `বাংলাদেশের গ্রামীণ ইউটিউব দর্শকদের জন্য "${topic}" বিষয়ে ৩টি আকর্ষণীয় ও ভাইরাল ভিডিও আইডিয়ার শিরোনাম দাও।
উদাহরণ: "১ লাখ টাকায় গরুর খামার শুরু করার ৫টা উপায়"
শুধুমাত্র ৩টি স্ট্রিংয়ের JSON Array দাও: ["আইডিয়া ১", "আইডিয়া ২", "আইডিয়া ৩"]`;

        try {
            const txt = await this.callModel(apiKey, "gemini-3.5-flash-lite", prompt, true);
            return JSON.parse(txt);
        } catch (_) {
            const txt = await this.callModel(apiKey, "gemini-2.5-flash", prompt, true);
            return JSON.parse(txt);
        }
    },

    async buildSceneScript(apiKey, storyText, sceneCount) {
        const prompt = `নিচের গল্প/বিষয়ের ওপর ঠিক ${sceneCount}টি দৃশ্যের (Scene) ভিডিও স্ক্রিপ্ট বানাও। প্রতিটি দৃশ্য ৫ সেকেন্ডের ক্লিপের জন্য।

গল্প: "${storyText}"

প্রতিটি দৃশ্যের জন্য নিচের ফিল্ডগুলো রাখো:
- "scene_number": 1 থেকে ${sceneCount} পর্যন্ত নম্বর
- "visual_prompt": ইংরেজিতে বিস্তারিত ভিডিও প্রম্পট (Wan 2.1 AI মডেলের জন্য, বাস্তবসম্মত গ্রামীণ দৃশ্য)
- "voice_text": বাংলায় বলার লাইন (সহজ বাংলা, ১০-১৫ শব্দের মধ্যে যাতে ৫ সেকেন্ডে বলা যায়)
- "sfx": "cow", "bird", "wind", "village", অথবা "none"

অবশ্যই ঠিক ${sceneCount}টি অবজেক্টের JSON Array রিটার্ন করো।`;

        try {
            const txt = await this.callModel(apiKey, "gemini-3.8-flash", prompt, true);
            return JSON.parse(txt);
        } catch (_) {
            const txt = await this.callModel(apiKey, "gemini-2.5-flash", prompt, true);
            return JSON.parse(txt);
        }
    }
};
