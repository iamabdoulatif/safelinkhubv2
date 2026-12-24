"use client";
import Image from "next/image";

export default function Logo({ dark = false }: { dark?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2 ${dark ? "text-paper" : "text-[#12301D]"}`}>
      <Image src={dark ? "/safelinkhub-mark-dark.svg" : "/safelinkhub-mark-light.svg"} alt="" width={84} height={82} aria-hidden="true" className="h-7 w-7 shrink-0 sm:h-8 sm:w-8" />
      <span translate="no" className="font-display text-lg font-extrabold tracking-tight max-[359px]:sr-only sm:text-xl">SafeLinkHub</span>
      </span>
      );
    }