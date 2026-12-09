const VoiceService = {
    getConfig() {
        return {
            tts_engine: "edge-tts",
            voice_id: document.getElementById("voiceSelect").value,
            voice_volume: 1.0,
            bg_music: document.getElementById("musicSelect").value,
            music_volume: 0.15,
            sfx_volume: 0.30
        };
    }
};
