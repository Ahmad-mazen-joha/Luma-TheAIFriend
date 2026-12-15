/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // ONNX Runtime wasm/loader live in public/ort and are fetched at runtime by
  // the TTS worker. Next serves public/ as-is, so no special config is needed.

  // Keep undici as a real Node dependency so the proxy dispatcher works in
  // route handlers (it must not be bundled/replaced).
  serverExternalPackages: ['undici', 'groq-sdk'],
};

export default nextConfig;
