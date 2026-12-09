# Google Colab বা Kaggle-এ চালানোর জন্য প্রথমে লাইব্রেরি ইনস্টল কমান্ড:
# !pip install -q torch diffusers transformers accelerate imageio[ffmpeg] requests

import time
import uuid
import requests
import torch
from diffusers import WanPipeline
from diffusers.utils import export_to_video

# আপনার Render / ওয়েবসাইটের লিংক এখানে বসান
SERVER_URL = "https://your-star-video-ai.onrender.com" 
WORKER_ID = f"gpu_worker_{uuid.uuid4().hex[:6]}"

print(f"🚀 Star Video AI GPU Worker চালু হচ্ছে... ID: {WORKER_ID}")
print("⏳ Wan 2.1 (1.3B) ফ্রি ভিডিও মডেল লোড হচ্ছে (প্রথমবার ২-৩ মিনিট লাগবে)...")

# Wan 2.1 1.3B মডেল লোড (ফ্রি T4 16GB GPU-তে সহজেই চলে)
model_id = "Wan-AI/Wan2.1-T2V-1.3B-Diffusers"
pipe = WanPipeline.from_pretrained(model_id, torch_dtype=torch.bfloat16)
pipe.to("cuda")
pipe.enable_model_cpu_offload() # মেমোরি সেভ করার জন্য

print("✅ মডেল রেডি! এখন সার্ভার থেকে কাজের জন্য অপেক্ষা করছি...")

while True:
    try:
        # প্রতি ১০ সেকেন্ড পর পর Queue থেকে কাজ খোঁজা
        res = requests.get(f"{SERVER_URL}/api/get-task", params={"worker_id": WORKER_ID}, timeout=15)
        data = res.json()

        if data.get("has_task"):
            job_id = data["job_id"]
            scene_num = data["scene_number"]
            prompt = data["visual_prompt"]

            print(f"\n🎬 নতুন কাজ পাওয়া গেছে! Job: {job_id} | Scene: {scene_num}")
            print(f"📝 Prompt: {prompt}")

            # ৫ সেকেন্ডের ভিডিও তৈরি (16 fps * 5 sec = 81 frames)
            output = pipe(
                prompt=prompt,
                negative_prompt="blurry, low quality, distorted, watermark, text, ugly",
                height=480,
                width=832,
                num_frames=81,
                guidance_scale=5.0,
                num_inference_steps=25
            ).frames[0]

            local_video_path = f"scene_{scene_num}.mp4"
            export_to_video(output, local_video_path, fps=16)
            print(f"✅ Scene {scene_num} তৈরি সম্পন্ন! সার্ভারে পাঠানো হচ্ছে...")

            # বানানো ভিডিও সার্ভারে আপলোড করা
            with open(local_video_path, "rb") as f:
                files = {"video": f}
                payload = {
                    "job_id": job_id,
                    "scene_number": scene_num,
                    "worker_id": WORKER_ID
                }
                upload_res = requests.post(f"{SERVER_URL}/api/upload-clip", data=payload, files=files, timeout=60)
                
            if upload_res.status_code == 200:
                print(f"🎉 Scene {scene_num} সফলভাবে আপলোড হয়েছে!")
            else:
                print(f"⚠️ আপলোডে সমস্যা: {upload_res.text}")

        else:
            print("💤 এখনো কোনো নতুন কাজ নেই... ১০ সেকেন্ড পর আবার চেক করবো।", end="\r")
            time.sleep(10)

    except Exception as e:
        print(f"\n❌ এরর হয়েছে: {e} | ১০ সেকেন্ড পর আবার চেষ্টা করা হবে...")
        time.sleep(10)
