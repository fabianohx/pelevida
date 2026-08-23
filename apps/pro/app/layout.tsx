import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });

export const metadata: Metadata = {
	title: "Pelevia · Atendimento",
	manifest: "/manifest.webmanifest",
	appleWebApp: { capable: true, statusBarStyle: "default", title: "Pelevia" },
};

/**
 * `viewportFit: "cover"` mais `interactiveWidget` porque a tela é usada em pé,
 * com teclado aberto por cima do formulário. Sem isso o campo em foco fica
 * atrás do teclado no iPhone, que é onde a clínica-piloto trabalha.
 */
export const viewport: Viewport = {
	width: "device-width",
	initialScale: 1,
	maximumScale: 1,
	viewportFit: "cover",
	themeColor: "#ffffff",
	interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: { children: ReactNode }) {
	return (
		<html lang="pt-BR" className={inter.variable}>
			<body className="font-sans">{children}</body>
		</html>
	);
}
