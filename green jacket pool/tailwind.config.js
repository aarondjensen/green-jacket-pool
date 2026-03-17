/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        masters: {
          green: '#1a5c38',
          gold: '#f0c040',
          'gold-dark': '#c9a030',
          cream: '#f5f2ea',
          dark: '#0d2e1c',
          light: '#e8ede9',
          board: '#f0ede4',
          'board-border': '#d4cfc4',
        }
      },
      fontFamily: {
        display: ['"Urbanist"', 'system-ui', 'sans-serif'],
        script: ['"Urbanist"', 'system-ui', 'sans-serif'],
        body: ['"Urbanist"', 'system-ui', 'sans-serif'],
      },
      backgroundImage: {
        'augusta': "url('https://www.thegreenjacketpool.com/images/background.jpg')",
      }
    },
  },
  plugins: [],
}
