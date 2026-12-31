import { auth, db } from "../web/firebase.js";

import {
  signInWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
  sendPasswordResetEmail,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";

import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const $ = id => document.getElementById(id);

const loginBtn = $("loginBtn");
const googleBtn = $("google");

function showMessage(message, success = false) {
  $("msg").className = "msg" + (success ? " ok" : "");
  $("msg").textContent = message;
}

function setLoading(loading, type = "email") {
  loginBtn.disabled = loading;
  googleBtn.disabled = loading;

  $("loginText").textContent =
    loading && type === "email" ? "Logging in..." : "Log in";

  if (loading && type === "google") {
    googleBtn.textContent = "Connecting to Google...";
  } else {
    googleBtn.innerHTML = `
      <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" alt="">
      Continue with Google
    `;
  }
}

function friendlyError(error) {
  const errors = {
    "auth/invalid-credential":
      "Incorrect email or password.",

    "auth/wrong-password":
      "Incorrect email or password.",

    "auth/user-not-found":
      "No account was found with that email.",

    "auth/invalid-email":
      "Enter a valid email address.",

    "auth/user-disabled":
      "This account has been disabled.",

    "auth/too-many-requests":
      "Too many attempts. Try again later.",

    "auth/network-request-failed":
      "Network error. Check your internet connection.",

    "auth/popup-closed-by-user":
      "Google login was cancelled.",

    "auth/popup-blocked":
      "Your browser blocked the Google login popup."
  };

  return errors[error.code] || "Something went wrong. Please try again.";
}

// Check existing session
onAuthStateChanged(auth, user => {
  if (user) {
    window.location.replace("dashboard.html");
  }
});

// Show/hide password
$("togglePassword").addEventListener("click", () => {
  const password = $("password");
  const visible = password.type === "password";

  password.type = visible ? "text" : "password";
  $("togglePassword").textContent = visible ? "Hide" : "Show";
});

// Email login
$("f").addEventListener("submit", async event => {
  event.preventDefault();

  showMessage("");

  const email = $("email").value.trim();
  const password = $("password").value;

  setLoading(true);

  try {
    await signInWithEmailAndPassword(auth, email, password);

    showMessage("Login successful. Redirecting...", true);

    window.location.replace("dashboard.html");

  } catch (error) {
    console.error("Email login error:", error);
    showMessage(friendlyError(error));

  } finally {
    setLoading(false);
  }
});

// Google login
googleBtn.addEventListener("click", async () => {
  showMessage("");
  setLoading(true, "google");

  try {
    const provider = new GoogleAuthProvider();

    provider.setCustomParameters({
      prompt: "select_account"
    });

    const result = await signInWithPopup(auth, provider);
    const user = result.user;

    const userRef = doc(db, "users", user.uid);
    const snapshot = await getDoc(userRef);

    if (!snapshot.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        fullName: user.displayName || "",
        email: user.email,
        emailVerified: user.emailVerified,
        onboardingCompleted: false,
        createdAt: serverTimestamp()
      });
    }

    window.location.replace("dashboard.html");

  } catch (error) {
    console.error("Google login error:", error);
    showMessage(friendlyError(error));

  } finally {
    setLoading(false);
  }
});

// Password reset
$("forgotPassword").addEventListener("click", async () => {
  const email = $("email").value.trim();

  if (!email) {
    showMessage("Enter your email address first.");
    $("email").focus();
    return;
  }

  try {
    await sendPasswordResetEmail(auth, email);

    showMessage(
      "If an account exists for that email, a password reset email will be sent.",
      true
    );

  } catch (error) {
    console.error("Password reset error:", error);

    if (error.code === "auth/invalid-email") {
      showMessage("Enter a valid email address.");
    } else {
      showMessage("Unable to send the reset email. Try again.");
    }
  }
});