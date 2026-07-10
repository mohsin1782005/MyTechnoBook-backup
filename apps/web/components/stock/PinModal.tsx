"use client";

import React, { useState } from "react";
import { Lock, Delete } from "lucide-react";
import { LoadingSpinner } from "@/components/shared/LoadingSpinner";

interface PinModalProps {
  onSuccess: () => void;
}

export function PinModal({ onSuccess }: PinModalProps) {
  const [pin, setPin] = useState("");
  const [attempts, setAttempts] = useState(5);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [loading, setLoading] = useState(false);

  const CORRECT_PIN = "1234";

  const handleKeyPress = (num: string) => {
    if (locked || loading || pin.length >= 6) return;
    setErrorMsg(null);
    setPin((prev) => prev + num);
  };

  const handleDelete = () => {
    if (locked || loading) return;
    setPin((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    if (locked || loading) return;
    setPin("");
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (locked || loading || pin.length < 4) return;

    setLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 800));

    if (pin === CORRECT_PIN) {
      setLoading(false);
      onSuccess();
    } else {
      const remaining = attempts - 1;
      setAttempts(remaining);
      setPin("");
      setLoading(false);

      if (remaining <= 0) {
        setLocked(true);
        setErrorMsg("Too many attempts. Page locked for 15 minutes.");
      } else {
        setErrorMsg(`Incorrect PIN. ${remaining} attempts remaining.`);
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/95 select-none">
      <div className="w-full max-w-sm px-6 text-center space-y-6">
        
        {/* Header Icon */}
        <div className="inline-flex p-4 rounded-full bg-teal-accent/20 border border-teal-accent/30 text-teal-accent">
          <Lock className="h-10 w-10 animate-bounce" />
        </div>

        {/* Headings */}
        <div className="space-y-2 text-white">
          <h2 className="text-2xl font-extrabold tracking-tight">Manager PIN Verification</h2>
          <p className="text-xs text-gray-300">Enter your 4-digit security PIN to view stock data.</p>
          <p className="text-[10px] text-teal-accent font-mono mt-1">(Hint for testing: enter 1234)</p>
        </div>

        {/* PIN Dots Displays */}
        <div className="flex justify-center space-x-3 py-3">
          {[...Array(4)].map((_, i) => (
            <div
              key={i}
              className={`h-4.5 w-4.5 rounded-full border-2 transition-all duration-150 ${
                pin.length > i
                  ? "bg-teal-accent border-teal-accent scale-110"
                  : "border-gray-500 bg-transparent"
              }`}
            />
          ))}
        </div>

        {/* Error / Warning Alert */}
        {errorMsg && (
          <div className="p-3 bg-error-red-bg border border-error-red/20 text-error-red text-xs font-semibold rounded-lg">
            {errorMsg}
          </div>
        )}

        {/* Pin Keypad Grid */}
        {!locked && (
          <div className="grid grid-cols-3 gap-3">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => handleKeyPress(num)}
                className="py-4 bg-white/5 hover:bg-white/10 text-white font-extrabold text-xl rounded-xl border border-white/10 active:scale-95 transition-all outline-none"
              >
                {num}
              </button>
            ))}

            <button
              type="button"
              onClick={handleClear}
              className="py-4 text-xs font-extrabold text-gray-400 hover:text-white transition-colors"
            >
              CLEAR
            </button>

            <button
              type="button"
              onClick={() => handleKeyPress("0")}
              className="py-4 bg-white/5 hover:bg-white/10 text-white font-extrabold text-xl rounded-xl border border-white/10 active:scale-95 transition-all outline-none"
            >
              0
            </button>

            <button
              type="button"
              onClick={handleDelete}
              className="py-4 flex items-center justify-center text-gray-400 hover:text-white transition-colors"
              aria-label="Delete last digit"
            >
              <Delete className="h-5 w-5" />
            </button>
          </div>
        )}

        {/* Submit button */}
        {!locked && (
          <button
            onClick={() => handleSubmit()}
            disabled={pin.length < 4 || loading}
            className="w-full py-3.5 bg-teal-accent hover:bg-teal-accent/90 disabled:bg-gray-700 disabled:opacity-50 text-white font-bold text-sm tracking-wide rounded-xl shadow-lg transition-colors flex justify-center items-center"
          >
            {loading ? <LoadingSpinner size="sm" light /> : "VERIFY PIN"}
          </button>
        )}

      </div>
    </div>
  );
}
