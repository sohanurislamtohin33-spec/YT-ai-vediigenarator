import os
import subprocess
import time
import uuid
import gc
import requests
import torch
from diffusers import WanPipeline
from diffusers.utils import export_to_video

# আপনার Vercel ওয়েবসাইটের লিংক বসান
SERVER_URL = "https://yt-vedioai.vercel.app"
WORKER_ID = f"gpu_{uuid.uuid4().hex[:6]}"
AUTO_STOP_AFTER_JOB = True

print(f"⚡ Star Video AI GPU Worker চালু | ID: {WORKER_ID}")
pipe = None

def load_wan():
    global pipe
    if pipe is not None:
        return pipe
    print("⏳ Wan 2.1 (1.3B) মডেল লোড হচ্ছে...")
    pipe = WanPipeline.from_pretrained("Wan-AI/Wan2.1-T2V-1.3B-Diffusers", torch_dtype=torch.bfloat16)
    pipe.to("cuda")
    pipe.enable_model_cpu_offload()
    print("✅ Wan 2.1 মডেল প্রস্তুত!")
    return pipe

def stop_runtime():
    global pipe
    print("🛑 সব কাজ শেষ! GPU মেমোরি খালি করে রানটাইম বন্ধ করা হচ্ছে...")
    try:
        pipe = None
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except Exception:
        pass
    try:
        from google.colab import runtime
        runtime.unassign()
        return
    except Exception:
        pass
    os._exit(0)

def make_scene_clip(model, prompt, voice_text, voice_id, out_path):
    frames = model(
        prompt=prompt,
        negative_prompt="blurry, low quality, distorted, watermark, text, ugly",
        height=480,
        width=832,
        num_frames=81,
        guidance_scale=5.0,
        num_inference_steps=25
    ).frames[0]

    raw_vid = out_path + "_raw.mp4"
    export_to_video(frames, raw_vid, fps=16)

    mp3_path = out_path + "_voice.mp3"
    clean_text = (voice_text or "নতুন দৃশ্য").replace('"', "").replace("\n", " ")

    try:
        subprocess.run(
            ["edge-tts", "--voice", voice_id or "bn-BD-PradeepNeural", "--text", clean_text, "--write-media", mp3_path],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )
        subprocess.run(
            ["ffmpeg", "-y", "-i", raw_vid, "-i", mp3_path, "-c:v", "copy", "-c:a", "aac", "-filter:a", "volume=1.0", "-t", "5", out_path],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )
    except Exception:
        os.replace(raw_vid, out_path)

    for p in [raw_vid, mp3_path]:
        if os.path.exists(p):
            os.remove(p)

def merge_job_scenes(job_id, total_scenes, audio_cfg):
    os.makedirs(f"merge_{job_id}", exist_ok=True)
    list_file = f"merge_{job_id}/list.txt"
    lines = []

    for s_num in range(1, total_scenes + 1):
        clip_file = f"scene_{job_id}_{s_num}.mp4"
        if os.path.exists(clip_file):
            lines.append(f"file '{os.path.abspath(clip_file)}'")

    if not lines:
        return None

    with open(list_file, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

    merged_file = f"merge_{job_id}/final.mp4"
    subprocess.run(
        ["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", list_file, "-c", "copy", merged_file],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
    )

    music_name = (audio_cfg or {}).get("bg_music", "none")
    music_file = f"assets/{music_name}.mp3"
    if music_name != "none" and os.path.exists(music_file):
        mixed_file = f"merge_{job_id}/final_mixed.mp4"
        subprocess.run(
            [
                "ffmpeg", "-y", "-i", merged_file, "-stream_loop", "-1", "-i", music_file,
                "-filter_complex", "[0:a]volume=1.0[a1];[1:a]volume=0.15[a2];[a1][a2]amix=inputs=2:duration=first:dropout_transition=2[aout]",
                "-map", "0:v", "-map", "[aout]", "-c:v", "copy", "-c:a", "aac", mixed_file
            ],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )
        return mixed_file

    return merged_file

def main():
    done_jobs = 0
    idle_ticks = 0
    local_job_scenes = {}

    while True:
        try:
            r = requests.get(f"{SERVER_URL}/api/get-task", params={"worker_id": WORKER_ID}, timeout=20)
            data = r.json()

            if data.get("has_task"):
                idle_ticks = 0
                model = load_wan()

                job_id = data["job_id"]
                scene_num = int(data["scene_number"])
                total_scenes = int(data.get("total_scenes") or 1)
                prompt = data["visual_prompt"]
                voice_text = data.get("voice_text", "")
                audio_cfg = data.get("audio_config") or {}
                voice_id = audio_cfg.get("voice_id", "bn-BD-PradeepNeural")

                clip_path = f"scene_{job_id}_{scene_num}.mp4"
                print(f"🎬 [{WORKER_ID}] Job {job_id} | Scene {scene_num}/{total_scenes} তৈরি হচ্ছে...")
                make_scene_clip(model, prompt, voice_text, voice_id, clip_path)

                with open(clip_path, "rb") as f:
                    requests.post(
                        f"{SERVER_URL}/api/upload-clip",
                        data={"job_id": job_id, "scene_number": scene_num, "worker_id": WORKER_ID},
                        files={"video": f},
                        timeout=90
                    )

                local_job_scenes.setdefault(job_id, set()).add(scene_num)

                # এই ওয়ার্কার সব সিন শেষ করলে মার্জ করে আপলোড করবে
                if len(local_job_scenes[job_id]) >= total_scenes:
                    final_mp4 = merge_job_scenes(job_id, total_scenes, audio_cfg)
                    if final_mp4 and os.path.exists(final_mp4):
                        with open(final_mp4, "rb") as vf:
                            requests.post(
                                f"{SERVER_URL}/api/complete-job",
                                data={"job_id": job_id, "worker_id": WORKER_ID},
                                files={"final_video": vf},
                                timeout=120
                            )
                    done_jobs += 1
                    print(f"🎉 Job {job_id} সম্পূর্ণ হয়েছে!")
            else:
                if AUTO_STOP_AFTER_JOB and done_jobs > 0 and idle_ticks >= 3:
                    stop_runtime()
                    break
                idle_ticks += 1
                time.sleep(10)

        except Exception as e:
            print(f"⚠️ এরর: {e} — ১০ সেকেন্ড পর আবার চেষ্টা...")
            time.sleep(10)

if __name__ == "__main__":
    main()
