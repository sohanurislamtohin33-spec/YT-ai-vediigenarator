const VoiceService = {
    getSettings() {
        return {
            tts_engine: "edge-tts",
            voice_id: document.getElementById("settingsVoice").value,
            voice_volume: 1.0,
            bg_music: document.getElementById("settingsMusic").value,
            music_volume: 0.15,
            sfx_volume: 0.30
        };
    }
};
