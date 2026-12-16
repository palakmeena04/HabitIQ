
import User from "../models/User.js";
import jwt from "jsonwebtoken";

// Generate JWT Token
const signToken = (id) => {
  return jwt.sign(
    { id },
    process.env.JWT_SECRET,
    {
      expiresIn: process.env.JWT_EXPIRES_IN || "30d",
    }
  );
};

// Remove password before sending user data
const safeUser = (user) => {
  const userData = user.toObject();
  delete userData.password;
  return userData;
};

// REGISTER
export const register = async (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        message: "Please provide name, email and password",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const existingUser = await User.findOne({
      email: normalizedEmail,
    });

    if (existingUser) {
      return res.status(400).json({
        message: "User already exists",
      });
    }

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password,
    });

    const token = signToken(user._id);

    return res.status(201).json({
      user: safeUser(user),
      token,
    });

  } catch (error) {
    console.error("Register Error:", error);

    return res.status(500).json({
      message: "Registration failed",
    });
  }
};

// LOGIN
export const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        message: "Please provide email and password",
      });
    }

    const user = await User.findOne({
      email: email.trim().toLowerCase(),
    });

    if (!user) {
  return res.status(401).json({
    message: "Invalid email or password",
  });
}

const isPasswordValid = await user.matchPassword(password);

if (!isPasswordValid) {
  // Support old plain-text passwords once
  if (user.password === password) {
    user.password = password;
    await user.save(); // Automatically hashes password
  } else {
    return res.status(401).json({
      message: "Invalid email or password",
    });
  }
}

    const token = signToken(user._id);

    return res.status(200).json({
      user: safeUser(user),
      token,
    });

  } catch (error) {
    console.error("Login Error:", error);

    return res.status(500).json({
      message: "Login failed",
    });
  }
};

// GET LOGGED-IN USER
export const me = async (req, res) => {
  try {
    return res.status(200).json({
      user: safeUser(req.user),
    });

  } catch (error) {
    console.error("Get User Error:", error);

    return res.status(500).json({
      message: "Failed to fetch user",
    });
  }
};

// UPDATE PROFILE
export const updateProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);

    if (!user) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    const { name, email, password } = req.body;

    if (name !== undefined) {
      user.name = name.trim();
    }

    if (email !== undefined) {
      user.email = email.trim().toLowerCase();
    }

    if (password) {
      user.password = password;
    }

    await user.save();

    return res.status(200).json({
      user: safeUser(user),
    });

  } catch (error) {
    console.error("Update Profile Error:", error);

    if (error.code === 11000) {
      return res.status(400).json({
        message: "Email already exists",
      });
    }

    return res.status(500).json({
      message: "Profile update failed",
    });
  }
};
