/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Plus Jakarta Sans"', '"Nunito"', 'system-ui', 'sans-serif'],
        sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        cosmos: {
          deep: '#141733',
          dusk: '#1E2347',
          indigo: '#23254A',
          mist: '#9BA3CF',
        },
        cream: {
          canvas: '#FFF9EF',
          paper: '#FFF3DD',
          parchment: '#FDF7EB',
          moon: '#FFF6E5',
        },
        ink: {
          indigo: '#1E224A',
          slate: '#58608A',
        },
        pop: {
          cyan: '#38D6FF',
          sky: '#1FB6FF',
          gold: '#FFB800',
          amber: '#FFC83D',
          coral: '#FF5745',
          mint: '#1FD18A',
          periwinkle: '#7B93FF',
          sakura: '#FF7AA2',
        },
      },
    },
  },
  plugins: [],
};
