import React, { useState, useEffect, useRef } from 'react';

const HEARTFELT_QUOTES = [
  'Gapapa hari ini kerasa berat, suatu saat semuanya bakal indah pada waktunya 🤍',
  'Kamu udah bertahan sejauh ini, itu aja udah hebat banget. Pelan-pelan ya ✨',
  'Capek itu wajar, kamu manusia bukan robot. Habis shift jangan lupa istirahat yang cukup ya 🌙',
  'Mungkin hari ini rasanya berat banget, tapi percayalah, dirimu di masa depan bakal berterima kasih karena kamu tetap melangkah 🌱',
  'Jangan terlalu keras sama diri sendiri. Kamu udah ngasih yang terbaik hari ini, dan itu sudah cukup 💛',
  'Kerja kerasmu mungkin gak selalu langsung terlihat hari ini, tapi usaha tulus gak pernah mengkhianati hasil 🌟',
  'Tarik napas pelan... masalah hari ini cuma numpang lewat, bukan buat tinggal selamanya 🌤️',
  'Kalau lagi capek atau ngerasa kurang, ingat: kamu berharga bukan cuma dari kerjaanmu, tapi dari ketulusan hatimu 🫂',
  'Badai paling kencang pun selalu punya batas waktu. Bertahan sebentar lagi ya, habis gelap pasti terang 🌈',
  'Semoga rezekimu dilancarkan, hatimu ditenangkan, dan setiap lelahmu dibalas kebaikan berlipat 🤍',
  'Gapapa kalau hari ini cuma bisa jalan pelan, yang penting kamu gak berhenti melangkah 🐾',
  'Pulang nanti jangan lupa makan enak ya, kamu pantas dapat hal-hal baik setelah kerja keras hari ini 🍜'
];

export default function PetCompanionOverlay() {
  const [quoteIdx, setQuoteIdx] = useState(null);
  const [bubbleVisible, setBubbleVisible] = useState(false);
  const [bounce, setBounce] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handlePetClick = () => {
    setBounce(true);
    setTimeout(() => setBounce(false), 380);

    setQuoteIdx((prev) => {
      let next = Math.floor(Math.random() * HEARTFELT_QUOTES.length);
      if (HEARTFELT_QUOTES.length > 1 && next === prev) {
        next = (next + 1) % HEARTFELT_QUOTES.length;
      }
      return next;
    });
    setBubbleVisible(true);

    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setBubbleVisible(false);
    }, 7000);
  };

  return (
    <div className="no-print fixed bottom-3 right-3 sm:bottom-5 sm:right-5 z-40 pointer-events-none flex flex-col items-end gap-2">
      <style>{`
        @keyframes jplc-pet-float {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-5px); }
        }
        @keyframes jplc-pet-blink {
          0%, 92%, 100% { transform: scaleY(1); }
          96% { transform: scaleY(0.1); }
        }
        .jplc-pet-idle {
          animation: jplc-pet-float 3.2s ease-in-out infinite;
        }
        .jplc-pet-eye {
          transform-origin: center;
          animation: jplc-pet-blink 4.5s ease-in-out infinite;
        }
      `}</style>

      {/* Heartfelt Speech Bubble */}
      {bubbleVisible && quoteIdx !== null && (
        <div className="pointer-events-auto max-w-[250px] sm:max-w-[290px] bg-[#171c26]/95 backdrop-blur-md border border-amber-300/40 rounded-2xl rounded-br-sm px-3.5 py-2.5 shadow-2xl text-slate-100 animate-fade-in relative">
          <button
            type="button"
            onClick={() => setBubbleVisible(false)}
            className="absolute top-1.5 right-2 text-[10px] text-slate-400 hover:text-white cursor-pointer"
            aria-label="Tutup pesan"
          >
            ✕
          </button>
          <p className="text-[11.5px] sm:text-xs font-semibold leading-relaxed pr-3 text-amber-50">
            "{HEARTFELT_QUOTES[quoteIdx]}"
          </p>
          <div className="mt-1 text-[9.5px] text-amber-300/80 font-bold">
            🐾 Tap lagi untuk kata penyemangat lain
          </div>
        </div>
      )}

      {/* Interactive Cute Pet Mascot */}
      <button
        type="button"
        onClick={handlePetClick}
        title="Ketuk aku untuk kata-kata semangat 🤍"
        className={`pointer-events-auto group relative flex items-center justify-center w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-[#181e29]/90 hover:bg-[#1f2736] border border-amber-300/35 shadow-lg shadow-black/40 cursor-pointer transition-transform active:scale-90 ${
          bounce ? 'scale-110' : 'jplc-pet-idle'
        }`}
      >
        <svg viewBox="0 0 64 64" className="w-9 h-9 sm:w-10 sm:h-10 drop-shadow">
          {/* Ears */}
          <path d="M16 24 L13 9 L26 18 Z" fill="#fef3c7" stroke="#f59e0b" strokeWidth="2" strokeLinejoin="round" />
          <path d="M48 24 L51 9 L38 18 Z" fill="#fef3c7" stroke="#f59e0b" strokeWidth="2" strokeLinejoin="round" />
          <path d="M17 21 L15.5 13 L23 18 Z" fill="#fda4af" />
          <path d="M47 21 L48.5 13 L41 18 Z" fill="#fda4af" />

          {/* Chibi Head/Body */}
          <ellipse cx="32" cy="36" rx="20" ry="18" fill="#fef3c7" stroke="#f59e0b" strokeWidth="2" />

          {/* Rosy Cheeks */}
          <ellipse cx="20" cy="38" rx="3.5" ry="2" fill="#fda4af" opacity="0.75" />
          <ellipse cx="44" cy="38" rx="3.5" ry="2" fill="#fda4af" opacity="0.75" />

          {/* Blinking Eyes */}
          <g className="jplc-pet-eye">
            <circle cx="24" cy="33" r="2.7" fill="#1e293b" />
            <circle cx="40" cy="33" r="2.7" fill="#1e293b" />
            <circle cx="25" cy="32" r="0.9" fill="#ffffff" />
            <circle cx="41" cy="32" r="0.9" fill="#ffffff" />
          </g>

          {/* Cute Nose & Smile */}
          <polygon points="32,37 30,35 34,35" fill="#fb7185" />
          <path d="M28 39 Q32 42 36 39" fill="none" stroke="#1e293b" strokeWidth="1.8" strokeLinecap="round" />

          {/* Tiny Heart Badge */}
          <path
            d="M32 50 C32 50 27 46.8 27 44.3 C27 42.9 28.1 42 29.3 42 C30.3 42 31.3 42.7 32 43.7 C32.7 42.7 33.7 42 34.7 42 C35.9 42 37 42.9 37 44.3 C37 46.8 32 50 32 50 Z"
            fill="#fb7185"
          />
        </svg>
      </button>
    </div>
  );
}
