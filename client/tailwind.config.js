/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors : {
        "primary-200" : "#E5E8CE",
        "primary-100" : "#789575",
        "secondary-200" : "#789575",
        "secondary-100" : "#2f4230",
        // Akshara sage palette: Pale Sage Ivory #E5E8CE + Muted Forest Sage #789575
        // Existing rose/amber utility names are mapped to readable sage shades.
        rose: {
          50: "#f4f6e8", 100: "#E5E8CE", 200: "#d3dab8", 300: "#b7c69c",
          400: "#93ad84", 500: "#789575", 600: "#5f7f5e", 700: "#4f6b4e",
          800: "#3e553e", 900: "#2f4230", 950: "#1e2d20"
        },
        amber: {
          50: "#f7f8ec", 100: "#E5E8CE", 200: "#d8dfba", 300: "#c2cfa3",
          400: "#a3b98c", 500: "#789575", 600: "#5f7f5e", 700: "#4f6b4e",
          800: "#3e553e", 900: "#2f4230", 950: "#1e2d20"
        }
      }
    },
  },
  plugins: [],
}
