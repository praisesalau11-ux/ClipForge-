import { auth, db } from "../web/firebase.js";
import * as C from "../data/countries.js";

import {
  createUserWithEmailAndPassword,
  updateProfile,
  deleteUser
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";

import {
  doc,
  runTransaction,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const $ = id => document.getElementById(id);

const form = $("f");
const button = $("submitBtn");
const buttonText = $("buttonText");

function msg(message, success = false) {
  $("msg").className = "msg" + (success ? " ok" : "");
  $("msg").textContent = message;
}

function calculateAge(value) {
  if (!value) return -1;

  const birth = new Date(value + "T00:00:00");
  const today = new Date();

  let age = today.getFullYear() - birth.getFullYear();

  if (
    today.getMonth() < birth.getMonth() ||
    (
      today.getMonth() === birth.getMonth() &&
      today.getDate() < birth.getDate()
    )
  ) age--;

  return age;
}

// Country data
const raw = C.countries || C.default || Object.values(C)[0] || [];

const countries = raw.map(c => {
  let dial = String(
    c.dial_code ||
    c.dialCode ||
    c.dial ||
    c.phone_code ||
    c.callingCode ||
    ""
  );

  if (dial && !dial.startsWith("+")) dial = "+" + dial;

  return {
    name: c.name,
    flag: c.flag || c.emoji || "",
    dial
  };
}).filter(c => c.name && c.dial)
.sort((a, b) => a.name.localeCompare(b.name));

countries.forEach((country, index) => {
  const option = document.createElement("option");

  option.value = index;
  option.textContent = `${country.flag} ${country.name}`;

  $("country").appendChild(option);
});

$("country").addEventListener("change", () => {
  const country = countries[Number($("country").value)];
  $("dial").value = country?.dial || "";
});

// Date of birth
const today = new Date();

$("dob").max = [
  today.getFullYear(),
  String(today.getMonth() + 1).padStart(2, "0"),
  String(today.getDate()).padStart(2, "0")
].join("-");

$("dob").addEventListener("change", () => {
  const age = calculateAge($("dob").value);
  $("age").value = age >= 0 ? age : "";
});

// Password visibility
document.querySelectorAll(".toggle-password").forEach(button => {
  button.addEventListener("click", () => {
    const input = $(button.dataset.target);
    const visible = input.type === "password";

    input.type = visible ? "text" : "password";
    button.textContent = visible ? "Hide" : "Show";
  });
});

// Password strength
$("password").addEventListener("input", () => {
  const password = $("password").value;

  let score = 0;

  if (password.length >= 8) score++;
  if (/[A-Z]/.test(password)) score++;
  if (/[a-z]/.test(password)) score++;
  if (/[0-9]/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;

  const strength = [
    { width: "0%", text: "Password strength" },
    { width: "20%", text: "Very weak" },
    { width: "40%", text: "Weak" },
    { width: "60%", text: "Fair" },
    { width: "80%", text: "Strong" },
    { width: "100%", text: "Very strong" }
  ][score];

  $("strengthBar").style.width = strength.width;
  $("strengthText").textContent = strength.text;
});

// Password matching
$("confirmPassword").addEventListener("input", () => {
  const matches =
    $("password").value === $("confirmPassword").value;

  $("confirmPassword").setCustomValidity(
    matches ? "" : "Passwords do not match."
  );
});

// Form progress
form.addEventListener("input", () => {
  const fields = [
    "fullName", "username", "email", "dob",
    "gender", "country", "phone", "accountType",
    "password", "confirmPassword"
  ];

  const completed = fields.filter(id => $(id).value.trim()).length;

  $("progress").style.width =
    `${Math.round(completed / fields.length * 100)}%`;
});

// Firebase error messages
function friendlyError(error) {
  const errors = {
    "auth/email-already-in-use":
      "This email already has an account. Try logging in.",

    "auth/invalid-email":
      "Enter a valid email address.",

    "auth/weak-password":
      "Choose a stronger password.",

    "auth/network-request-failed":
      "Network error. Check your internet connection.",

    "auth/too-many-requests":
      "Too many attempts. Try again later.",

    "permission-denied":
      "Database permission denied. Check your Firestore security rules."
  };

  return errors[error.code] ||
    "Registration failed. Please try again.";
}

// Registration
form.addEventListener("submit", async event => {
  event.preventDefault();

  msg("");

  const fullName = $("fullName").value.trim();
  const username = $("username").value.trim().toLowerCase();
  const email = $("email").value.trim();
  const password = $("password").value;
  const confirmPassword = $("confirmPassword").value;
  const age = calculateAge($("dob").value);

  const country = countries[Number($("country").value)];

  if (age < 18) {
    return msg("You must be at least 18 years old to register.");
  }

  if (!country) {
    return msg("Please select your country.");
  }

  if (!/^[a-z0-9_.]{3,20}$/.test(username)) {
    return msg("Username must contain 3–20 letters, numbers, dots or underscores.");
  }

  if (password.length < 8) {
    return msg("Your password must contain at least 8 characters.");
  }

  if (password !== confirmPassword) {
    return msg("Your passwords do not match.");
  }

  if (!$("terms").checked) {
    return msg("Please accept the Terms of Service and Privacy Policy.");
  }

  button.disabled = true;
  buttonText.textContent = "Creating your account...";

  let user = null;

  try {
    const credential = await createUserWithEmailAndPassword(
      auth,
      email,
      password
    );

    user = credential.user;

    await updateProfile(user, {
      displayName: fullName
    });

    // Reserve username and create profile atomically.
    await runTransaction(db, async transaction => {
      const usernameRef = doc(db, "usernames", username);
      const userRef = doc(db, "users", user.uid);

      const existing = await transaction.get(usernameRef);

      if (existing.exists()) {
        throw new Error("USERNAME_TAKEN");
      }

      transaction.set(usernameRef, {
        uid: user.uid,
        createdAt: serverTimestamp()
      });

      transaction.set(userRef, {
        uid: user.uid,
        fullName,
        username,
        email: user.email,
        dob: $("dob").value,
        age,
        gender: $("gender").value,
        country: country.name,
        dialCode: country.dial,
        phone: $("phone").value.trim(),
        accountType: $("accountType").value,
        business: $("business").value.trim(),
        website: $("website").value.trim(),
        emailVerified: false,
        onboardingCompleted: false,
        createdAt: serverTimestamp()
      });
    });

    msg("Account created successfully. Redirecting...", true);

    setTimeout(() => {
      window.location.href = "dashboard.html";
    }, 1000);

  } catch (error) {
    console.error("Signup error:", error);

    // Avoid leaving an Auth account behind if profile creation fails.
    if (user) {
      try {
        await deleteUser(user);
      } catch (cleanupError) {
        console.error("Account cleanup failed:", cleanupError);
      }
    }

    msg(
      error.message === "USERNAME_TAKEN"
        ? "That username is already taken. Choose another."
        : friendlyError(error)
    );

  } finally {
    button.disabled = false;
    buttonText.textContent = "Create my account";
  }
});