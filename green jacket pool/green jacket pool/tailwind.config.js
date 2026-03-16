/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        masters: {
          green: '#1a5c38',
          gold: '#c9a84c',
          cream: '#f5f0e8',
          dark: '#0d2e1c',
          light: '#e8f0eb',
        }
      },
      fontFamily: {
        display: ['Georgia', 'serif'],
      }
    },
  },
  plugins: [],
}
