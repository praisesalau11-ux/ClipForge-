import { GoogleGenAI } from "@google/genai";
import ffmpegPath from "ffmpeg-static";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const M = {
  text: process.env.TEXT_MODEL || "gemini-3.5-flash-lite",
  image: process.env.IMAGE_MODEL || "gemini-3.1-flash-image",
  tts: process.env.TTS_MODEL || "gemini-3.8-flash-tts",
  video: process.env.VIDEO_MODEL || "veo-3.1-generate-preview"
};
const DEFAULT_VOICE = process.env.ELEVEN_VOICE_ID || "JBFqnCBsd6RMkjVDRZzb";

const firstData = (r) => r.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
const extOf = (type) => { const e = (type || "image/png").split("/")[1] || "png"; return e === "jpeg" ? "jpg" : e; };

async function plan(c) {
  const b = c.brand || {};
  const r = await ai.models.generateContent({
    model: M.text,
    contents: `You are a senior advertising copywriter and art director.
Brand: ${b.name || "the business"} (${b.industry || "general business"}). Tone: ${b.tone || "friendly and confident"}. Audience: ${b.audience || "general customers"}. About: ${b.about || "n/a"}. Website: ${b.website || "n/a"}.
Platform: ${c.platform}. Goal: ${c.goal || "Sales"}. Offer or idea: ${c.prompt}
Write a real, ready-to-post ad. Return JSON with keys:
headline (max 8 words, punchy),
caption (a hook first line, two short benefit lines, a clear call to action, then 4 hashtags),
script (voiceover of 28 to 35 words: hook, benefit, call to action, brand name),
imagePrompt (a professional vertical 4:5 advertising poster or product photo, studio lighting, clean layout, with the exact headline text and the brand name as readable text),
scenes (array of exactly 3 vertical 9:16 image prompts for a video ad: 1 the hook, 2 the product or benefit, 3 a closing frame with the brand name and call to action as readable text),
videoPrompt (an 8 second vertical ad: strong hook shot, close-ups, upbeat music, one short spoken line in quotes, ending on the brand name and call to action).`,
    config: { responseMimeType: "application/json" }
  });
  return JSON.parse(r.text);
}

async function image(prompt) {
  const r = await ai.models.generateContent({
    model: M.image,
    contents: prompt,
    config: { responseModalities: ["TEXT", "IMAGE"] }
  });
  const d = firstData(r);
  if (!d) throw new Error("No image returned. The prompt may have been blocked.");
  return { buf: Buffer.from(d.data, "base64"), type: d.mimeType || "image/png" };
}

function wav(pcm) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(24000, 24); h.writeUInt32LE(48000, 28);
  h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

async function googleSpeech(text) {
  const r = await ai.models.generateContent({
    model: M.tts,
    contents: [{ parts: [{ text: `Say in a warm, confident advertising tone: ${text}` }] }],
    config: {
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } } }
    }
  });
  const d = firstData(r);
  if (!d) throw new Error("No audio returned.");
  return { buf: wav(Buffer.from(d.data, "base64")), ext: "wav", type: "audio/wav" };
}

async function elevenSpeech(text, voiceId) {
  const id = /^[A-Za-z0-9]{10,40}$/.test(voiceId || "") ? voiceId : DEFAULT_VOICE;
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${id}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: {
      "xi-api-key": process.env.ELEVENLABS_API_KEY,
      "Content-Type": "application/json",
      Accept: "audio/mpeg"
    },
    body: JSON.stringify({ text, model_id: process.env.ELEVEN_MODEL || "eleven_multilingual_v2" })
  });
  if (!r.ok) throw new Error(`ElevenLabs ${r.status}: ${(await r.text()).slice(0, 150)}`);
  return { buf: Buffer.from(await r.arrayBuffer()), ext: "mp3", type: "audio/mpeg" };
}

async function speech(text, voiceId) {
  if (process.env.ELEVENLABS_API_KEY) {
    try { return await elevenSpeech(text, voiceId); }
    catch (e) { console.error("ElevenLabs failed, using Google voice:", e.message); }
  }
  return googleSpeech(text);
}

// ---- ffmpeg slideshow video ----
function ff(args, okCodes = [0]) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, args);
    let err = "";
    p.stderr.on("data", (d) => { err += d; });
    p.on("error", reject);
    p.on("close", (code) => okCodes.includes(code) ? resolve(err) : reject(new Error("ffmpeg failed: " + err.slice(-300))));
  });
}
async function duration(file) {
  const err = await ff(["-i", file], [0, 1]);
  const m = err.match(/Duration: (\d+):(\d+):([\d.]+)/);
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 12;
}

async function slideshow(images, audio) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cf-"));
  try {
    const files = images.map((im, i) => {
      const f = path.join(dir, `i${i}.${extOf(im.type)}`);
      fs.writeFileSync(f, im.buf);
      return f;
    });
    const aud = path.join(dir, `a.${audio.ext}`);
    fs.writeFileSync(aud, audio.buf);

    const total = Math.min(Math.max((await duration(aud)) + 0.5, 6), 30);
    const frames = Math.round((total / files.length) * 25);
    const args = ["-y"];
    files.forEach((f) => args.push("-i", f));
    args.push("-i", aud);

    const parts = files.map((_, i) =>
      `[${i}:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,` +
      `zoompan=z='min(zoom+0.0012,1.15)':d=${frames}:s=720x1280:fps=25,setsar=1[v${i}]`);
    parts.push(files.map((_, i) => `[v${i}]`).join("") + `concat=n=${files.length}:v=1:a=0[v]`);

    const out = path.join(dir, "out.mp4");
    args.push("-filter_complex", parts.join(";"), "-map", "[v]", "-map", `${files.length}:a`,
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast",
      "-c:a", "aac", "-shortest", "-movflags", "+faststart", out);
    await ff(args);
    return fs.readFileSync(out);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ---- Veo (needs paid Google access) ----
async function veo(prompt) {
  let op = await ai.models.generateVideos({ model: M.video, prompt, config: { aspectRatio: "9:16" } });
  while (!op.done) {
    await new Promise((r) => setTimeout(r, 10000));
    op = await ai.operations.getVideosOperation({ operation: op });
  }
  const v = op.response?.generatedVideos?.[0]?.video;
  if (!v) throw new Error("No video returned. The prompt may have been blocked.");
  const tmp = path.join(os.tmpdir(), `clip-${Date.now()}.mp4`);
  await ai.files.download({ file: v, downloadPath: tmp });
  const buf = fs.readFileSync(tmp);
  fs.unlinkSync(tmp);
  return buf;
}

// save(name, buffer, type) returns { url, dl }
export async function generate(c, save) {
  const p = await plan(c);
  const out = { headline: p.headline, caption: p.caption, script: p.script };
  const t = c.type;

  if (t === "Images and caption" || t === "Full post pack") {
    const i = await image(p.imagePrompt);
    const f = await save(`image.${extOf(i.type)}`, i.buf, i.type);
    out.imageUrl = f.url; out.imageDl = f.dl;
  }
  if (t === "Voiceover" || t === "Full post pack") {
    const a = await speech(p.script, c.voiceId);
    const f = await save(`voiceover.${a.ext}`, a.buf, a.type);
    out.audioUrl = f.url; out.audioDl = f.dl;
  }
  if (t === "Video ad") {
    const prompts = (Array.isArray(p.scenes) && p.scenes.length >= 3 ? p.scenes : [p.imagePrompt, p.imagePrompt, p.imagePrompt]).slice(0, 3);
    const [a, ...imgs] = await Promise.all([speech(p.script, c.voiceId), ...prompts.map(image)]);
    const f = await save("ad.mp4", await slideshow(imgs, a), "video/mp4");
    out.videoUrl = f.url; out.videoDl = f.dl;
  }
  if (t === "Short video") {
    const f = await save("video.mp4", await veo(p.videoPrompt), "video/mp4");
    out.videoUrl = f.url; out.videoDl = f.dl;
  }
  return out;
}

export async function videoModels() {
  const out = [];
  const pager = await ai.models.list();
  for await (const m of pager) {
    if (/veo/i.test(m.name)) out.push({ name: m.name, actions: m.supportedActions });
  }
  return out;
}