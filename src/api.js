// Adresse de l'API : VITE_API_URL si défini, sinon la même machine que la page
// sur le port 3001 (permet d'ouvrir le site depuis un téléphone du réseau local).
export const API = import.meta.env.VITE_API_URL
  || `${window.location.protocol}//${window.location.hostname}:3001`
