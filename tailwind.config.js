/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    './src/renderer/**/*.{html,ts,tsx}',
    './index.html',
  ],
  theme: {
    extend: {
      colors: {
        accounting: {
          50: '#f0f9ff',
          100: '#e0f2fe',
          500: '#0ea5e9',
          600: '#0284c7',
          900: '#0c4a6e',
        },
      },
      fontFamily: {
        sans: ['"Segoe UI"', 'system-ui', 'sans-serif'],
        arabic: ['"Segoe UI"', '"Traditional Arabic"', 'Tahoma', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
