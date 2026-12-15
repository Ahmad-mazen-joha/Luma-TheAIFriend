'use client';

import dynamic from 'next/dynamic';

// The robot uses canvas, webcam, AudioContext, and a Web Worker, so it must
// only ever render in the browser (no SSR).
const App = dynamic(() => import('../App'), {
  ssr: false,
  loading: () => <main className="w-screen h-screen bg-[#070b14]" />,
});

export default function Page() {
  return <App />;
}
