import React, { useContext, useEffect, useRef } from "react";
import { absUrl } from "../utils/seo";
import { assets } from "../assets/assets";
import { AppContext } from "../context/AppContext";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import axios from "axios";
import { Helmet } from "react-helmet-async";

const EmailVerify = () => {
  // CRITICAL: Ensure userData is destructured to access the email
  const { backendUrl, isLoggedin, userData, getUserData } = useContext(AppContext);
  const navigate = useNavigate();
  const inputRefs = useRef([]);

  useEffect(() => {
    // Redirect if already verified
    isLoggedin && userData && userData.isAccountVerified && navigate("/");
  }, [isLoggedin, userData, navigate]);

  const handleInput = (e, index) => {
    if (e.target.value.length > 0 && index < inputRefs.current.length - 1) {
      inputRefs.current[index + 1].focus();
    }
  };

  const handleKeyDown = (e, index) => {
    if (e.key === "Backspace" && e.target.value === "" && index > 0) {
      inputRefs.current[index - 1].focus();
    }
  };

  const handlePaste = (e) => {
    const paste = e.clipboardData.getData("text");
    const pasteArray = paste.split("").slice(0, 6);
    pasteArray.forEach((char, index) => {
      if (inputRefs.current[index]) {
        inputRefs.current[index].value = char;
      }
    });
  };

  // 1. Corrected typo from onSumbitHandler to onSubmitHandler
  const onSubmitHandler = async (e) => {
    e.preventDefault();
    
    // Safety check: ensure userData and email exist before proceeding
    if (!userData || !userData.email) {
        toast.error("User email data is missing. Please try logging in again.");
        return;
    }

    try {
      const otpArray = inputRefs.current.map((e) => e.value);
      const otp = otpArray.join("");
      const userEmail = userData.email; // Get the user's email

      // 2. CRITICAL FIX: Send both email and token (aliased as 'otp')
      const { data } = await axios.post(
        backendUrl + "/api/auth/verify-account",
        { 
          email: userEmail, // Send the email
          token: otp       // Send the OTP code (named 'token' in the backend destructuring)
        },
        { withCredentials: true }
      );
      
      if (data.success) {
        toast.success(data.message);
        getUserData(); // Refresh user data to update verification status
        navigate("/");
      } else {
        toast.error(data.message);
      }
    } catch (error) {
      toast.error(error.response?.data?.message || error.message);
    }
  };

  return (
    <>
      <Helmet>
        <title>Email Verify | 1AnchorMovies</title>
        <meta
          name="description"
          content="Verify your email to access 1AnchorMovies and start downloading the latest movies."
        />
        <link rel="canonical" href={absUrl("/verify-email")} />
      </Helmet>

      <div
        className="relative w-full min-h-screen flex items-center justify-center bg-cover bg-center"
        style={{
          backgroundImage:
            "linear-gradient(to bottom, rgba(0,0,0,0.4), rgba(0,0,0,0.8)), url('/bg.png')",
        }}
      >
        <div className="absolute inset-0 backdrop-blur-[2px]" />

        <form
          // 3. Updated function name here
          onSubmit={onSubmitHandler}
          className="relative z-10 bg-blue-900/40 backdrop-blur-md p-8 sm:p-10 rounded-2xl shadow-xl w-full max-w-md border border-white/10 text-white"
        >
          <h1 className="text-3xl font-bold text-center mb-4">Email Verification</h1>
          <p className="text-center mb-6 text-blue-100">
            Enter the 6-digit OTP sent to your email
          </p>

          <div className="flex justify-between mb-6" onPaste={handlePaste}>
            {Array(6)
              .fill(0)
              .map((_, index) => (
                <input
                  key={index}
                  type="text"
                  maxLength="1"
                  required
                  ref={(el) => (inputRefs.current[index] = el)}
                  className="w-10 h-12 bg-[#333A5C] text-white text-center text-xl rounded-md"
                  onInput={(e) => handleInput(e, index)}
                  onKeyDown={(e) => handleKeyDown(e, index)}
                />
              ))}
          </div>

          <button
            type="submit"
            className="w-full py-2.5 rounded-full bg-black text-white font-semibold hover:bg-white hover:text-black transition duration-200"
          >
            Verify Email
          </button>
        </form>
      </div>
    </>
  );
};

export default EmailVerify;