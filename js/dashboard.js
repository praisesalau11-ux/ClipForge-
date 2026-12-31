
import { auth, db } from "../web/firebase.js";

import {
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";

import {
  doc,
  collection,
  query,
  orderBy,
  limit,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";


const $ = (id) => document.getElementById(id);

let unsubscribeProfile = null;
let unsubscribeCampaigns = null;
let currentUser = null;


/* ------------------------------
   GENERAL HELPERS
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
  const value = name || email || "C";
  return value.trim().charAt(0).toUpperCase() || "C";
}

function formatDate(timestamp) {
  if (!timestamp) return "Date unavailable";

  const date = timestamp.toDate
    ? timestamp.toDate()
    : new Date(timestamp);

  if (Number.isNaN(date.getTime())) {
    return "Date unavailable";
  }

  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric"
  });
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

function normaliseStatus(status) {
  return String(status || "Unknown").trim();
}

function statusClass(status) {
  const value = normaliseStatus(status).toLowerCase();

  if (
    value === "completed" ||
    value === "complete" ||
    value === "success" ||
    value === "succeeded"
  ) {
    return "completed";
  }

  if (value === "failed" || value === "error") {
    return "failed";
  }

  if (
    value === "processing" ||
    value === "queued" ||
    value === "pending"
  ) {
    return "processing";
  }

  return "";
}


/* ------------------------------
   MOBILE SIDEBAR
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

document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    closeSidebar();
  }
});

document.querySelectorAll(".side-link").forEach(link => {
  link.addEventListener("click", closeSidebar);
});


/* ------------------------------
   PROFILE
------------------------------ */

function updateProfileUI(user, data = {}) {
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
  setText("topAvatar", initial);

  setText("hello", `Welcome back, ${name}.`);

  const credits = Number.isFinite(Number(data.credits))
    ? Math.max(0, Number(data.credits))
    : 0;

  setText("statCredits", credits.toLocaleString());
  setText("sideCredits", `${credits.toLocaleString()} credits`);
  setText("topCredits", credits.toLocaleString());

  const hasBrand =
    Boolean(data.brand) &&
    (
      typeof data.brand === "string"
        ? data.brand.trim().length > 0
        : Object.keys(data.brand).length > 0
    );

  const banner = $("banner");

  if (banner) {
    banner.hidden = hasBrand;
  }
}


/* ------------------------------
   PROFILE LISTENER
------------------------------ */

function listenToProfile(user) {
  if (unsubscribeProfile) {
    unsubscribeProfile();
  }

  const userRef = doc(db, "users", user.uid);

  unsubscribeProfile = onSnapshot(
    userRef,

    snapshot => {
      if (!snapshot.exists()) {
        updateProfileUI(user, {});
        return;
      }

      updateProfileUI(user, snapshot.data());
    },

    error => {
      console.error("Profile listener error:", error);
      setText("msg", "Unable to load your profile.");
    }
  );
}


/* ------------------------------
   CAMPAIGN STATISTICS
------------------------------ */

function updateCampaignStats(campaigns) {
  const total = campaigns.length;

  const completed = campaigns.filter(campaign => {
    const status = normaliseStatus(campaign.status).toLowerCase();

    return [
      "completed",
      "complete",
      "success",
      "succeeded"
    ].includes(status);
  }).length;

  const processing = campaigns.filter(campaign => {
    const status = normaliseStatus(campaign.status).toLowerCase();

    return [
      "processing",
      "queued",
      "pending"
    ].includes(status);
  }).length;

  setText("statCampaigns", total);
  setText("statCompleted", completed);
  setText("statProcessing", processing);
}


/* ------------------------------
   CAMPAIGN PREVIEW
------------------------------ */

function getCampaignMedia(campaign) {
  const image =
    safeUrl(campaign.imageUrl) ||
    safeUrl(campaign.image);

  const video =
    safeUrl(campaign.videoUrl) ||
    safeUrl(campaign.video);

  const audio =
    safeUrl(campaign.audioUrl) ||
    safeUrl(campaign.audio);

  return {
    image,
    video,
    audio
  };
}

function campaignPreview(campaign) {
  const media = getCampaignMedia(campaign);

  if (media.image) {
    return `
      <img
        src="${escapeHTML(media.image)}"
        alt="Campaign preview"
        loading="lazy"
      >
    `;
  }

  if (media.video) return "▶";
  if (media.audio) return "♫";

  return "✦";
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

  const status = normaliseStatus(campaign.status);

  const media = getCampaignMedia(campaign);

  const caption = campaign.caption || "";

  const actions = [];

  if (media.image) {
    actions.push(`
      <a
        href="${escapeHTML(media.image)}"
        target="_blank"
        rel="noopener noreferrer"
      >
        View image
      </a>
    `);
  }

  if (media.video) {
    actions.push(`
      <a
        href="${escapeHTML(media.video)}"
        target="_blank"
        rel="noopener noreferrer"
      >
        View video
      </a>
    `);
  }

  if (media.audio) {
    actions.push(`
      <a
        href="${escapeHTML(media.audio)}"
        target="_blank"
        rel="noopener noreferrer"
      >
        Listen
      </a>
    `);
  }

  if (caption) {
    actions.push(`
      <button
        type="button"
        class="copy-caption"
      >
        Copy caption
      </button>
    `);
  }

  return `
    <article class="campaign-card">

      <div class="campaign-preview">
        ${campaignPreview(campaign)}
      </div>

      <div class="campaign-info">
        <h3>${escapeHTML(title)}</h3>

        <p>
          ${escapeHTML(campaign.platform || "Platform not specified")}
          ·
          ${escapeHTML(formatDate(campaign.createdAt))}
        </p>
      </div>

      <span class="campaign-status ${statusClass(status)}">
        ${escapeHTML(status)}
      </span>

      ${
        actions.length
          ? `<div class="campaign-actions">${actions.join("")}</div>`
          : ""
      }

      <textarea
        class="campaign-caption-data"
        hidden
      >${escapeHTML(caption)}</textarea>

    </article>
  `;
}


/* ------------------------------
   RENDER CAMPAIGNS
------------------------------ */

function renderCampaigns(campaigns) {
  const list = $("list");

  if (!list) return;

  updateCampaignStats(campaigns);

  if (!campaigns.length) {
    list.innerHTML = `
      <div class="empty-state">
        <p>You haven't created any campaigns yet.</p>
        <a href="campaign-generator.html" class="text-link">
          Create your first campaign →
        </a>
      </div>
    `;

    return;
  }

  list.innerHTML = campaigns
    .slice(0, 5)
    .map(renderCampaign)
    .join("");

  list.querySelectorAll(".copy-caption").forEach(button => {
    button.addEventListener("click", async () => {
      const card = button.closest(".campaign-card");
      const caption = card?.querySelector(".campaign-caption-data")?.value;

      if (!caption) return;

      try {
        await navigator.clipboard.writeText(caption);

        button.textContent = "Copied";

        setTimeout(() => {
          button.textContent = "Copy caption";
        }, 1800);

      } catch (error) {
        console.error("Copy failed:", error);
        setText("msg", "Unable to copy caption.");
      }
    });
  });
}


/* ------------------------------
   CAMPAIGN LISTENER
------------------------------ */

function listenToCampaigns(user) {
  if (unsubscribeCampaigns) {
    unsubscribeCampaigns();
  }

  const campaignsRef = collection(
    db,
    "users",
    user.uid,
    "campaigns"
  );

  const campaignsQuery = query(
    campaignsRef,
    orderBy("createdAt", "desc"),
    limit(20)
  );

  unsubscribeCampaigns = onSnapshot(
    campaignsQuery,

    snapshot => {
      const campaigns = snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
      }));

      renderCampaigns(campaigns);
    },

    error => {
      console.error("Campaign listener error:", error);

      const list = $("list");

      if (list) {
        list.innerHTML = `
          <div class="empty-state">
            Unable to load campaigns. Check your connection and Firestore rules.
          </div>
        `;
      }
    }
  );
}


/* ------------------------------
   LOGOUT
------------------------------ */

$("logout")?.addEventListener("click", async () => {
  const button = $("logout");

  button.disabled = true;
  button.textContent = "Logging out...";

  try {
    await signOut(auth);

    window.location.href = "../html/login.html";

  } catch (error) {
    console.error("Logout error:", error);

    button.disabled = false;
    button.textContent = "Log out";

    setText("msg", "Unable to log out. Please try again.");
  }
});


/* ------------------------------
   AUTHENTICATION
------------------------------ */

onAuthStateChanged(auth, user => {
  if (!user) {
    window.location.href = "../html/login.html";
    return;
  }

  currentUser = user;

  listenToProfile(user);
  listenToCampaigns(user);
});


/* ------------------------------
   CLEANUP
------------------------------ */

window.addEventListener("pagehide", () => {
  unsubscribeProfile?.();
  unsubscribeCampaigns?.();
});
