const VoiceService = {
    getAudioConfig() {
        const voice = document.getElementById('voiceSelect').value;
        const music = document.getElementById('musicSelect').value;

        return {
            tts_engine: "edge-tts",
            voice_id: voice, // bn-BD-PradeepNeural অথবা bn-BD-NabanitaNeural
            voice_volume: 1.0, // ১০০% ভলিউম
            bg_music: music,
            music_volume: 0.15, // ১৫% ভলিউম
            sfx_volume: 0.30 // ৩০% ভলিউম
        };
    },

    // ব্রাউজারে ছোট ভয়েস প্রিভিউ শোনানোর জন্য (Web Speech API)
    previewVoice(text) {
        if ('speechSynthesis' in window) {
            const utterance = new SpeechSynthesisUtterance(text);
            utterance.lang = 'bn-BD';
            window.speechSynthesis.speak(utterance);
        }
    }
};
