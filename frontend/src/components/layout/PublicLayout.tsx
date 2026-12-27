import "@/styles/public/shell.css";
import "@/styles/public/pages.css";
import "@/styles/public/continuity.css";

import { Navbar } from "./Navbar";
import { Footer } from "./Footer";
import { FooterFaq } from "./Footer";
import { PublicFollow } from "@/components/public/PublicFollow";
import { SkipToContent } from "@/components/public/SkipToContent";

interface PublicLayoutProps {
  children: React.ReactNode;
  showFaq?: boolean;
}

export function PublicLayout({
  children,
  showFaq = true,
}: PublicLayoutProps) {
  return (
    <div className="public-shell flex min-h-screen flex-col">
      <SkipToContent />
      <Navbar />
      <main
        className="public-page-canvas flex-1"
        id="main-content"
      >
        {children}
        {showFaq ? <FooterFaq /> : null}
      </main>
      <Footer />
      <PublicFollow />
    </div>
  );
}
