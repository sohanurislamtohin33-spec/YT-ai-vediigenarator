const GeminiService = {
    async callGemini(apiKey, model, prompt, isJson = false) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
        
        const body = {
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
                temperature: 0.7
            }
        };

        if (isJson) {
            body.generationConfig.responseMimeType = "application/json";
        }

        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });

        if (!response.ok) {
            const err = await response.json();
            throw new Error(err.error?.message || "Gemini API কল ব্যর্থ হয়েছে");
        }

        const data = await response.json();
        return data.candidates[0].content.parts[0].text;
    },

    // ধাপ ১: ৩টি ভাইরাল আইডিয়া তৈরি
    async generateIdeas(apiKey, topic) {
        const prompt = `তুমি বাংলাদেশের গ্রামীণ দর্শকদের জন্য ইউটিউব কনটেন্ট বিশেষজ্ঞ।
        বিষয়: "${topic}"
        এই বিষয়ের ওপর ৩টি অত্যন্ত আকর্ষণীয় ও ভাইরাল ইউটিউব ভিডিওর শিরোনাম (আইডিয়া) দাও। 
        উদাহরণ: "১ লাখ টাকায় গরুর খামার শুরু করার ৫টা উপায়"
        শুধুমাত্র JSON ফরম্যাটে ৩টি আইডিয়ার একটি Array রিটার্ন করো। যেমন: ["আইডিয়া ১", "আইডিয়া ২", "আইডিয়া ৩"]`;

        try {
            const res = await this.callGemini(apiKey, 'gemini-3.5-flash-lite', prompt, true);
            return JSON.parse(res);
        } catch (e) {
            // মডেল না পাওয়া গেলে স্ট্যান্ডার্ড ফ্ল্যাশ মডেলে ফলব্যাক
            const fallbackRes = await this.callGemini(apiKey, 'gemini-2.5-flash', prompt, true);
            return JSON.parse(fallbackRes);
        }
    },

    // ধাপ ২: ৬০টি Scene-এর সম্পূর্ণ স্ক্রিপ্ট তৈরি
    async generateScript(apiKey, story, sceneCount) {
        const prompt = `তুমি একজন দক্ষ ভিডিও স্ক্রিপ্ট রাইটার। নিচের গল্পের ওপর ভিত্তি করে ঠিক ${sceneCount}টি দৃশ্যের (Scene) একটি ভিডিও স্ক্রিপ্ট তৈরি করো। প্রতিটি দৃশ্য ৫ সেকেন্ডের হবে।

        গল্প/বিষয়: "${story}"

        প্রতিটি দৃশ্যের জন্য নিচের তথ্যগুলো দিতে হবে:
        1. "scene_number": দৃশ্য নম্বর (1 থেকে ${sceneCount})
        2. "visual_prompt": ভিডিওতে কি দেখাবে তার বিস্তারিত ইংরেজি বর্ণনা (Wan 2.1 AI ভিডিও জেনারেটরের জন্য উপযোগী, যেমন: "Cinematic shot of a Bangladeshi farmer feeding healthy cows in a green village farm, natural sunlight, realistic, 4k")
        3. "voice_text": ওই ৫ সেকেন্ডে বাংলায় কি বলা হবে (সহজ ও সাবলীল বাংলা, সর্বোচ্চ ১২-১৫ শব্দ যাতে ৫ সেকেন্ডে বলা শেষ হয়)
        4. "sfx": দৃশ্যের সাথে মানানসই সাউন্ড এফেক্টের নাম ইংরেজিতে ("cow", "bird", "wind", "village", অথবা "none")

        অবশ্যই ঠিক ${sceneCount}টি অবজেক্টের একটি JSON Array রিটার্ন করো।`;

        try {
            const res = await this.callGemini(apiKey, 'gemini-3.8-flash', prompt, true);
            return JSON.parse(res);
        } catch (e) {
            const fallbackRes = await this.callGemini(apiKey, 'gemini-2.5-flash', prompt, true);
            return JSON.parse(fallbackRes);
        }
    }
};
