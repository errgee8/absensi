import React, { useState, useEffect } from 'react';
import { getAppNow } from '../../utils/time';

export default function LiveWitaClock({
  className = '',
  suffixClassName = 'text-xs font-semibold tracking-widest text-[#A9A7A0]',
  showSuffix = true,
  separator = '.'
}) {
  const [now, setNow] = useState(() => getAppNow());

  useEffect(() => {
    const t = setInterval(() => {
      if (!document.hidden) setNow(getAppNow());
    }, 1000);
    const onVis = () => {
      if (!document.hidden) setNow(getAppNow());
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const formatted = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Makassar',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  })
    .format(now)
    .replace(/:/g, separator);

  return (
    <>
      <span className={className}>{formatted}</span>
      {showSuffix && <span className={suffixClassName}>WITA</span>}
    </>
  );
}
