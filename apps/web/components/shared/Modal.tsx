import React from "react";
import { X } from "lucide-react";

interface ModalProps {
  isOpen: boolean;
  onClose?: () => void;
  title?: string;
  children: React.ReactNode;
  hideCloseButton?: boolean;
}

export function Modal({ isOpen, onClose, title, children, hideCloseButton = false }: ModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-x-hidden overflow-y-auto outline-none focus:outline-none">
      {/* Backdrop */}
      <div 
        className="fixed inset-0 bg-navy/50 transition-opacity animate-fade-in" 
        onClick={!hideCloseButton ? onClose : undefined}
      />

      {/* Modal Container */}
      <div className="relative w-full max-w-lg mx-auto my-6 z-50 px-4 animate-scale-up">
        <div className="relative flex flex-col w-full bg-white border border-teal-accent/20 rounded-xl shadow-2xl outline-none focus:outline-none overflow-hidden">
          
          {/* Header */}
          {(title || (!hideCloseButton && onClose)) && (
            <div className="flex items-center justify-between p-5 border-b border-light-grey bg-navy text-white">
              <h3 className="text-lg font-semibold tracking-wide">
                {title}
              </h3>
              {!hideCloseButton && onClose && (
                <button
                  className="p-1 ml-auto bg-transparent border-0 text-white hover:text-teal-accent transition-colors duration-200 outline-none focus:outline-none"
                  onClick={onClose}
                  aria-label="Close modal"
                >
                  <X className="h-5 w-5" />
                </button>
              )}
            </div>
          )}

          {/* Body */}
          <div className="relative p-6 flex-auto bg-white">
            {children}
          </div>
          
        </div>
      </div>
    </div>
  );
}
