import React from 'react';

export const BouncingFootball: React.FC<{ className?: string }> = ({ className = 'w-11 h-11' }) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`animate-ball-bounce ${className}`}
    aria-hidden="true"
  >
    <circle cx="32" cy="32" r="28" fill="#FFFFFF" stroke="#D4AF37" strokeWidth="3" />
    <polygon
      points="32,18 43,26 39,39 25,39 21,26"
      fill="#0A1633"
      stroke="#D4AF37"
      strokeWidth="1.5"
    />
    <path d="M32 18V6M43 26L56 21M39 39L49 52M25 39L15 52M21 26L8 21" stroke="#0A1633" strokeWidth="2.5" strokeLinecap="round" />
    <polygon points="32,4 27,9 37,9" fill="#0A1633" />
    <polygon points="58,21 53,16 55,27" fill="#0A1633" />
    <polygon points="6,21 11,16 9,27" fill="#0A1633" />
    <polygon points="15,54 13,46 22,52" fill="#0A1633" />
    <polygon points="49,54 51,46 42,52" fill="#0A1633" />
  </svg>
);

export const RoyalCrownIcon: React.FC<{ className?: string }> = ({ className = 'w-6 h-6' }) => (
  <svg
    viewBox="0 0 32 32"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M4 23L6.5 10L12 15.5L16 7L20 15.5L25.5 10L28 23H4Z"
      fill="#D4AF37"
      stroke="#FFF4C4"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <rect x="5" y="25" width="22" height="3" rx="1.5" fill="#F3D37A" />
  </svg>
);
