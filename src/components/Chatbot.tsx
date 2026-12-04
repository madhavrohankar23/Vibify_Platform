import { MessageCircle } from 'lucide-react';
import { Link } from 'react-router-dom';

// Every entry point opens the same authenticated, MongoDB-backed AI conversation.
const Chatbot = () => (
  <Link to="/ai-chat" aria-label="Open Vibify AI"
    className="fixed bottom-24 md:bottom-6 right-6 z-50 w-14 h-14 rounded-full bg-primary text-primary-foreground shadow-lg flex items-center justify-center transition-transform hover:scale-105 active:scale-95">
    <MessageCircle className="w-6 h-6" />
  </Link>
);
export default Chatbot;
