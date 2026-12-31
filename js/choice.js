
import { auth, db } from "../web/firebase.js";

import {
  GoogleAuthProvider,
  signInWithPopup
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";

import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const googleButton = document.getElementById("google");
const message = document.getElementById("msg");

function showMessage(text, type = "error") {
  message.textContent = text;
  message.className = type === "success"
    ? "choice-message success"
    : "choice-message";
}

googleButton.addEventListener("click", async () => {

  if (googleButton.disabled) return;

  googleButton.disabled = true;
  googleButton.style.opacity = "0.65";

  showMessage("Connecting to Google...", "success");

  try {

    const provider = new GoogleAuthProvider();

    provider.setCustomParameters({
      prompt: "select_account"
    });

    const result = await signInWithPopup(auth, provider);

    const user = result.user;

    const userRef = doc(db, "users", user.uid);

    const userSnapshot = await getDoc(userRef);

    if (!userSnapshot.exists()) {

      await setDoc(userRef, {
        uid: user.uid,
        email: user.email,
        fullName: user.displayName || "",
        photoURL: user.photoURL || "",
        provider: "google",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });

    }

    showMessage("Account connected. Opening your dashboard...", "success");

    window.location.href = "dashboard.html";

  } catch (error) {

    console.error("Google authentication error:", error);

    let errorMessage = "Unable to create your account. Please try again.";

    if (
      error.code === "auth/popup-closed-by-user" ||
      error.code === "auth/cancelled-popup-request"
    ) {
      errorMessage = "Google sign-in was cancelled.";
    }

    if (error.code === "auth/popup-blocked") {
      errorMessage = "Your browser blocked the Google sign-in popup. Allow popups and try again.";
    }

    if (error.code === "auth/unauthorized-domain") {
      errorMessage = "This domain is not authorized in Firebase Authentication.";
    }

    if (error.code === "auth/network-request-failed") {
      errorMessage = "Network error. Check your internet connection.";
    }

    showMessage(errorMessage);

  } finally {

    googleButton.disabled = false;
    googleButton.style.opacity = "1";

  }

});
