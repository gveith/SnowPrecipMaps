import { SevenDaySnowPrecipMap } from "./SevenDaySnowPrecipMap";

export default function App() {
  return (
    <main className="min-h-screen bg-slate-100 px-3 py-6 text-slate-900 sm:px-6">
      <section className="mx-auto w-full max-w-5xl rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-5">
        <h1 className="mb-3 text-lg font-semibold sm:text-xl">7-Day Snow & Precip Map</h1>
        <SevenDaySnowPrecipMap area="bachelor" apiBase="/api/snow-precip" />
      </section>
    </main>
  );
}
