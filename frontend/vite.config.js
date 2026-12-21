import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The app calls the API directly at VITE_API_URL (see src/api.js), so no dev proxy is needed.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
  },
});
