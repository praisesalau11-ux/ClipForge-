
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
      message.textContent = "No additional voices are available.";
      return;
    }

    voices.forEach(voice => {
      if (!voice.voice_id || !voice.name) return;

      const option = document.createElement("option");

      option.value = voice.voice_id;
      option.textContent = voice.name;

      select.appendChild(option);
    });

    message.textContent = "Choose a voice for your campaign.";

  } catch (error) {
    console.error("Voice loading error:", error);

    message.textContent =
      "Voice options could not be loaded. Default voice is available.";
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
  const title =
    campaign.headline ||
    campaign.prompt ||
    campaign.title ||
    "Untitled campaign";

  const status = campaign.status || "Unknown";

  const image =
    safeUrl(campaign.imageUrl) ||
    safeUrl(campaign.image);

  const video =
    safeUrl(campaign.videoUrl) ||
    safeUrl(campaign.video);

  const audio =
    safeUrl(campaign.audioUrl) ||
    safeUrl(campaign.audio);

  const preview = image
    ? `<img src="${escapeHTML(image)}" alt="Campaign image" loading="lazy">`
    : video
      ? "▶"
      : audio
        ? "♫"
        : "✦";

  const actions = [];

  if (image) {
    actions.push(`
      <a href="${escapeHTML(image)}"
        target="_blank"
        rel="noopener noreferrer">
        View image
      </a>
    `);
  }

  if (video) {
    actions.push(`
      <a href="${escapeHTML(video)}"
        target="_blank"
        rel="noopener noreferrer">
        View video
      </a>
    `);
  }

  if (audio) {
    actions.push(`
      <a href="${escapeHTML(audio)}"
        target="_blank"
        rel="noopener noreferrer">
        Listen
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
        actions.length
          ? `<div class="campaign-footer">${actions.join("")}</div>`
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

      $("campaignList").innerHTML = `
        <div class="empty-state">
          Unable to load your campaigns.
        </div>
      `;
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
    // Refresh the signed-in user's authentication token.
    const token = await currentUser.getIdToken();

    // Read the latest profile before creating the campaign.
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

    // Save the campaign under the authenticated user's account.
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

    // Ask the backend to process the saved campaign.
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

    // The backend accepted the generation request.
    $("prompt").value = "";
    setText("characterCount", "0 / 500");

    setText(
      "formError",
      "Campaign submitted successfully. Track its progress below."
    );

    $("formError").style.color = "#86efac";

    // Scroll to the campaign history.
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
