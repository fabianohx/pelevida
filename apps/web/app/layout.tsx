import type { Metadata } from "next";
import { Inter } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

/* A Airbnb Cereal é proprietária. DESIGN.md indica a Inter como substituta
   aberta mais próxima; é a primeira da pilha em `--font-sans`. */
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });

export const metadata: Metadata = {
	title: "Pelevia",
};

export default function RootLayout({ children }: { children: ReactNode }) {
	return (
		<html lang="pt-BR" className={inter.variable}>
			<body className="font-sans">{children}</body>
		</html>
	);
}
