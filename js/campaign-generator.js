import { auth, db } from "../web/firebase.js";

import {
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";

import {
  doc,
  getDoc,
  collection,
  addDoc,
  query,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";


/* ------------------------------
   CONFIGURATION
------------------------------ */

const API_URL = "https://clipforge-qui6.onrender.com";

const $ = id => document.getElementById(id);

let currentUser = null;
let userProfile = {};
let unsubscribeProfile = null;
let unsubscribeCampaigns = null;
let isGenerating = false;


/* ------------------------------
   HELPERS
------------------------------ */

function setText(id, value) {
  const element = $(id);

  if (element) {
    element.textContent = value;
  }
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function getInitial(name, email) {
  return (name || email || "C").trim().charAt(0).toUpperCase();
}

function safeUrl(value) {
  try {
    const url = new URL(value);

    if (url.protocol !== "https:") {
      return "";
    }

    return url.href;
  } catch {
    return "";
  }
}

function getDate(timestamp) {
  if (!timestamp) return "Date unavailable";

  const date = timestamp.toDate
    ? timestamp.toDate()
    : new Date(timestamp);

  if (Number.isNaN(date.getTime())) {
    return "Date unavailable";
  }

  return date.toLocaleDateString();
}

function showError(message) {
  const error = $("formError");

  if (error) {
    error.textContent = message;
    error.style.color = "";
  }
}

function clearError() {
  showError("");
}


/* ------------------------------
   SIDEBAR
------------------------------ */

const sidebar = $("sidebar");
const overlay = $("sidebarOverlay");
const menuToggle = $("menuToggle");

function openSidebar() {
  sidebar?.classList.add("open");
  overlay?.classList.add("show");

  menuToggle?.setAttribute("aria-expanded", "true");

  document.body.style.overflow = "hidden";
}

function closeSidebar() {
  sidebar?.classList.remove("open");
  overlay?.classList.remove("show");

  menuToggle?.setAttribute("aria-expanded", "false");

  document.body.style.overflow = "";
}

menuToggle?.addEventListener("click", () => {
  if (sidebar?.classList.contains("open")) {
    closeSidebar();
  } else {
    openSidebar();
  }
});

$("sidebarClose")?.addEventListener("click", closeSidebar);
overlay?.addEventListener("click", closeSidebar);

document.querySelectorAll(".nav-link").forEach(link => {
  link.addEventListener("click", closeSidebar);
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeSidebar();
});


/* ------------------------------
   PROFILE
------------------------------ */

function renderProfile(user, data = {}) {
  userProfile = data;

  const name =
    data.displayName ||
    data.name ||
    user.displayName ||
    user.email?.split("@")[0] ||
    "Creator";

  const email = user.email || "";

  const initial = getInitial(name, email);

  setText("sideName", name);
  setText("sideEmail", email);
  setText("sideAvatar", initial);

  const credits = Number.isFinite(Number(data.credits))
    ? Math.max(0, Number(data.credits))
    : 0;

  setText("sideCredits", credits.toLocaleString());
  setText("topCredits", credits.toLocaleString());
  setText("balanceCredits", credits.toLocaleString());

  const brand = data.brand;

  if (brand && typeof brand === "object") {
    setText(
      "brandName",
      brand.name || brand.businessName || "Your brand"
    );

    setText(
      "brandDescription",
      brand.description || brand.industry || "Brand information available"
    );
  } else if (typeof brand === "string" && brand.trim()) {
    setText("brandName", brand);
    setText("brandDescription", "Your saved brand information");
  } else {
    setText("brandName", "Your brand");
    setText(
      "brandDescription",
      "Add your brand information in your profile."
    );
  }
}

function listenToProfile(user) {
  unsubscribeProfile?.();

  const userRef = doc(db, "users", user.uid);

  unsubscribeProfile = onSnapshot(
    userRef,

    snapshot => {
      renderProfile(
        user,
        snapshot.exists() ? snapshot.data() : {}
      );
    },

    error => {
      console.error("Profile listener error:", error);
    }
  );
}


/* ------------------------------
   VOICES
------------------------------ */

async function loadVoices() {
  const select = $("voice");
  const message = $("voiceMessage");

  if (!select || !currentUser) return;

  try {
    if (message) {
      message.textContent = "Loading voices...";
    }

    const token = await currentUser.getIdToken();

    const response = await fetch(`${API_URL}/voices`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    if (!response.ok) {
      throw new Error(`Voice request failed: ${response.status}`);
    }

    const voices = await response.json();

    select.innerHTML = '<option value="">Default voice</option>';

    if (!Array.isArray(voices) || voices.length === 0) {
      if (message) {
        message.textContent = "No additional voices are available.";
      }
      return;
    }

    let loaded = 0;

    voices.forEach(voice => {
      const voiceId = voice.voice_id || voice.id;

      if (!voiceId || !voice.name) return;

      const option = document.createElement("option");

      option.value = voiceId;
      option.textContent = voice.name;

      select.appendChild(option);
      loaded++;
    });

    if (message) {
      message.textContent = loaded
        ? "Choose a voice for your campaign."
        : "No usable voices were returned. Default voice is available.";
    }

  } catch (error) {
    console.error("Voice loading error:", error);

    if (message) {
      message.textContent =
        "Voice options could not be loaded. Default voice is available.";
    }
  }
}


/* ------------------------------
   CHARACTER COUNTER
------------------------------ */

$("prompt")?.addEventListener("input", event => {
  setText(
    "characterCount",
    `${event.target.value.length} / 500`
  );
});


/* ------------------------------
   CAMPAIGN STATUS
------------------------------ */

function statusClass(status) {
  const value = String(status || "").toLowerCase();

  if ([
    "done",
    "completed",
    "complete",
    "success",
    "succeeded"
  ].includes(value)) {
    return "completed";
  }

  if ([
    "failed",
    "error"
  ].includes(value)) {
    return "failed";
  }

  if ([
    "queued",
    "processing",
    "pending"
  ].includes(value)) {
    return "processing";
  }

  return "";
}


/* ------------------------------
   CAMPAIGN CARD
------------------------------ */

function renderCampaign(campaign) {
  const outputs = campaign.outputs || {};

  const title =
    outputs.headline ||
    campaign.headline ||
    campaign.prompt ||
    campaign.title ||
    "Untitled campaign";

  const status = campaign.status || "Unknown";

  const image =
    safeUrl(outputs.imageUrl) ||
    safeUrl(campaign.imageUrl) ||
    safeUrl(campaign.image);

  const video =
    safeUrl(outputs.videoUrl) ||
    safeUrl(campaign.videoUrl) ||
    safeUrl(campaign.video);

  const audio =
    safeUrl(outputs.audioUrl) ||
    safeUrl(campaign.audioUrl) ||
    safeUrl(campaign.audio);

  const imageDownload = safeUrl(outputs.imageDl);
  const videoDownload = safeUrl(outputs.videoDl);
  const audioDownload = safeUrl(outputs.audioDl);

  const caption = outputs.caption || campaign.caption || "";
  const script = outputs.script || campaign.script || "";

  let preview = `<div class="campaign-placeholder">✦</div>`;

  if (image) {
    preview = `
      <img
        src="${escapeHTML(image)}"
        alt="Generated campaign image"
        loading="lazy"
      >
    `;
  } else if (video) {
    preview = `
      <video
        controls
        playsinline
        preload="metadata"
        src="${escapeHTML(video)}"
      ></video>
    `;
  } else if (audio) {
    preview = `
      <div class="campaign-audio">
        <span>♫ Generated voiceover</span>
        <audio
          controls
          preload="metadata"
          src="${escapeHTML(audio)}"
        ></audio>
      </div>
    `;
  }

  const actions = [];

  if (image) {
    actions.push(`
      <a
        href="${escapeHTML(image)}"
        target="_blank"
        rel="noopener noreferrer"
      >
        View image
      </a>
    `);
  }

  if (imageDownload) {
    actions.push(`
      <a
        href="${escapeHTML(imageDownload)}"
        target="_blank"
        rel="noopener noreferrer"
        download
      >
        Download image
      </a>
    `);
  }

  if (videoDownload) {
    actions.push(`
      <a
        href="${escapeHTML(videoDownload)}"
        target="_blank"
        rel="noopener noreferrer"
      >
        Download video
      </a>
    `);
  }

  if (audioDownload) {
    actions.push(`
      <a
        href="${escapeHTML(audioDownload)}"
        target="_blank"
        rel="noopener noreferrer"
      >
        Download audio
      </a>
    `);
  }

  return `
    <article class="campaign-card">

      <div class="campaign-preview">
        ${preview}
      </div>

      <div class="campaign-info">
        <strong>${escapeHTML(title)}</strong>

        <small>
          ${escapeHTML(campaign.platform || "Platform not specified")}
          ·
          ${escapeHTML(getDate(campaign.createdAt))}
        </small>
      </div>

      <span class="campaign-status ${statusClass(status)}">
        ${escapeHTML(status)}
      </span>

      ${
        caption
          ? `
            <div class="campaign-content">
              <strong>Caption</strong>
              <p>${escapeHTML(caption)}</p>
            </div>
          `
          : ""
      }

      ${
        script
          ? `
            <div class="campaign-content">
              <strong>Voiceover script</strong>
              <p>${escapeHTML(script)}</p>
            </div>
          `
          : ""
      }

      ${
        actions.length
          ? `<div class="campaign-footer">${actions.join("")}</div>`
          : ""
      }

      ${
        status.toLowerCase() === "done" && !image && !video && !audio
          ? `
            <p class="campaign-output-warning">
              Generation completed, but no media URL was returned.
            </p>
          `
          : ""
      }

    </article>
  `;
}


/* ------------------------------
   CAMPAIGN LISTENER
------------------------------ */

function listenToCampaigns(user) {
  unsubscribeCampaigns?.();

  const campaignsRef = collection(
    db,
    "users",
    user.uid,
    "campaigns"
  );

  const campaignsQuery = query(
    campaignsRef,
    orderBy("createdAt", "desc"),
    limit(10)
  );

  unsubscribeCampaigns = onSnapshot(
    campaignsQuery,

    snapshot => {
      const campaigns = snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
      }));

      const list = $("campaignList");

      if (!list) return;

      if (!campaigns.length) {
        list.innerHTML = `
          <div class="empty-state">
            No campaigns yet.
            <br>
            Your generated campaigns will appear here.
          </div>
        `;

        return;
      }

      list.innerHTML = campaigns
        .map(renderCampaign)
        .join("");
    },

    error => {
      console.error("Campaign loading error:", error);

      const list = $("campaignList");

      if (list) {
        list.innerHTML = `
          <div class="empty-state">
            Unable to load your campaigns.
          </div>
        `;
      }
    }
  );
}


/* ------------------------------
   GENERATION BUTTON
------------------------------ */

function setGenerating(value) {
  isGenerating = value;

  const button = $("generateButton");
  const buttonText = $("buttonText");

  if (!button) return;

  button.disabled = value;

  if (buttonText) {
    buttonText.textContent = value
      ? "Submitting campaign..."
      : "✦ Generate campaign";
  }
}


/* ------------------------------
   CREATE CAMPAIGN
------------------------------ */

async function createCampaign(event) {
  event.preventDefault();

  if (!currentUser || isGenerating) return;

  clearError();

  const prompt = $("prompt").value.trim();
  const goal = $("goal").value;
  const type = $("type").value;
  const platform = $("platform").value;
  const voiceId = $("voice").value;

  if (prompt.length < 5) {
    showError("Please provide a more detailed campaign description.");
    $("prompt").focus();
    return;
  }

  if (prompt.length > 500) {
    showError("Your campaign description is too long.");
    return;
  }

  setGenerating(true);

  try {
    const token = await currentUser.getIdToken();

    const profileSnapshot = await getDoc(
      doc(db, "users", currentUser.uid)
    );

    const profile = profileSnapshot.exists()
      ? profileSnapshot.data()
      : {};

    const credits = Number(profile.credits || 0);

    if (!Number.isFinite(credits) || credits < 0) {
      throw new Error("Your credit balance could not be verified.");
    }

    const campaignsRef = collection(
      db,
      "users",
      currentUser.uid,
      "campaigns"
    );

    const campaignData = {
      prompt,
      goal,
      type,
      platform,
      voiceId: voiceId || "",
      brand: profile.brand || {},
      status: "Queued",
      createdAt: serverTimestamp()
    };

    const campaignDoc = await addDoc(
      campaignsRef,
      campaignData
    );

    setText(
      "buttonText",
      "Sending to generation service..."
    );

    const response = await fetch(`${API_URL}/generate`, {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },

      body: JSON.stringify({
        campaignId: campaignDoc.id
      })
    });

    let result = {};

    try {
      result = await response.json();
    } catch {
      result = {};
    }

    if (!response.ok || result.ok === false) {
      throw new Error(
        result.error ||
        result.message ||
        `Generation request failed (${response.status}).`
      );
    }

    $("prompt").value = "";
    setText("characterCount", "0 / 500");

    setText(
      "formError",
      "Campaign submitted successfully. Track its progress below."
    );

    $("formError").style.color = "#86efac";

    $("campaignList")?.scrollIntoView({
      behavior: "smooth",
      block: "center"
    });

  } catch (error) {
    console.error("Campaign generation error:", error);

    showError(
      error.message ||
      "Unable to submit campaign. Please try again."
    );

  } finally {
    setGenerating(false);
  }
}

$("campaignForm")?.addEventListener(
  "submit",
  createCampaign
);


/* ------------------------------
   LOGOUT
------------------------------ */

$("logout")?.addEventListener("click", async () => {
  try {
    await signOut(auth);
    window.location.href = "login.html";
  } catch (error) {
    console.error("Logout error:", error);
    showError("Unable to log out. Please try again.");
  }
});


/* ------------------------------
   AUTHENTICATION
------------------------------ */

onAuthStateChanged(auth, async user => {
  if (!user) {
    window.location.href = "login.html";
    return;
  }

  currentUser = user;

  listenToProfile(user);
  listenToCampaigns(user);

  await loadVoices();
});


/* ------------------------------
   CLEANUP
------------------------------ */

window.addEventListener("pagehide", () => {
  unsubscribeProfile?.();
  unsubscribeCampaigns?.();
});
