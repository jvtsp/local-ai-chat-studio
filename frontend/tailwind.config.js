/** @type {import('tailwindcss').Config} */
export default {
    content: [
        "./index.html",
        "./src/**/*.{js,ts,jsx,tsx}",
    ],
    theme: {
        extend: {
            colors: {
                background: '#000000', // Grok is pitch black
                surface: '#16181c', // Dark gray bubbles
                border: '#2f3336',
                primary: '#eff3f4', // Grok uses white text as primary action color mostly
                secondary: '#71767b' // Muted text
            }
        },
    },
    plugins: [],
}
