/* eslint-disable @next/next/no-img-element -- the picture is already small, and there is no image server */
import mei from "@/images/mei.webp";
import { TITLE } from "@/lib/ui";
import { source } from "./HomeParts";

const STEPS = [
  {
    title: "Get your archive",
    text: "On X, open Settings, Your account, then Download an archive of your data. It can take a day or more.",
    look: "bg-[#e4e9ff] text-[#14204a]",
  },
  {
    title: "Choose the .zip here",
    text: "Photos, videos and messages never leave your device. Only the words of your tweets are checked.",
    look: "bg-[#ffb400] text-[#14204a]",
  },
  {
    title: "Delete the worst first",
    text: "Open each flagged tweet on X and delete it there. Keep the ones you still like.",
    look: "bg-[#ff7f66] text-[#14204a]",
  },
];

/** Shown in the tool until there are results. */
export function StartHere() {
  return (
    <div className="space-y-3 sm:space-y-4">
      <section className="relative overflow-hidden rounded-[28px] bg-[#1f45ff] text-white p-6 sm:p-9 min-h-[220px] sm:min-h-[270px]">
        <div className="relative z-10 max-w-[58%] sm:max-w-[54%]">
          <h1 className={TITLE}>Read them before someone else does.</h1>
          <p className="mt-3 text-[16px] sm:text-[18px] leading-[1.45]">Add your X archive and pick what to check for.</p>
        </div>
        <img
          {...source(mei)}
          alt=""
          className="absolute -bottom-5 -right-8 sm:right-4 h-[210px] sm:h-[285px] w-auto max-w-none"
        />
      </section>
      <ol className="grid sm:grid-cols-3 gap-3 sm:gap-4">
        {STEPS.map((step, i) => (
          <li key={step.title} className={`rounded-[28px] p-6 flex sm:flex-col gap-5 sm:gap-8 ${step.look}`}>
            <span aria-hidden="true" className="font-heading font-extrabold tracking-[-0.045em] text-[52px] leading-[0.8]">
              {i + 1}
            </span>
            <span className="text-[16px] leading-[1.5]">
              <strong className="block mb-1.5 text-[20px] leading-tight">{step.title}</strong>
              {step.text}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
