import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import { convertirAncienneAdresse, intercepterLiens } from './route.js'

convertirAncienneAdresse()
intercepterLiens()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
