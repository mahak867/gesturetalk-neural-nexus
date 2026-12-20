import Link from 'next/link';

export const metadata = { title: 'Privacy – GestureTalk' };

export default function Privacy() {
  return (
    <main className="mx-auto max-w-2xl p-6 leading-relaxed">
      <h1 className="mb-4 text-3xl font-bold">Privacy</h1>
      <ul className="list-disc space-y-3 pl-6">
        <li>No account, no tracking, no analytics, no advertising.</li>
        <li>Your settings, message history and learned words are stored only in this browser (localStorage). Clearing site data or using “Delete history” removes them. Settings → Patient data → “Clear all patient data on this device” removes everything at once: people and their signs, history, the ward log, calibration and bed details.</li>
        <li>Before first use with a patient, GestureTalk shows this notice in English, Hindi or Tamil and asks for consent: from the patient, or from a family member or nominee on their behalf. It keeps a record of who agreed, when and to which notice, on this device only. Settings → Consent and your data lets you export everything stored as one file, or withdraw consent, which erases all patient data on this device.</li>
        <li>Speech is produced by your device’s built-in voice.</li>
        <li>Sign recognition runs entirely in this browser. Glove data and recorded signs are never uploaded. A backup file is only created when you choose “Back up”.</li>
        <li>The glove connects directly to this device over Bluetooth. Its data never leaves the device.</li>
        <li>The camera (hand or face mode, and Look to choose) is processed in this browser. No video or image is uploaded or recorded.</li>
        <li>“Carer asks” is off by default. When you press “Hear the carer”, the browser’s own speech recognition turns the carer’s words into text. Some browsers do this on the device; others (Chrome without an on-device model) send the audio to the browser maker’s speech service. The app tells you which before it listens. Typed questions never leave the device.</li>
        <li>AI sentence suggestions are off by default. When turned on, what you type, and the carer’s question for smart replies, is sent only to the Ollama server configured by whoever runs this app (by default the same computer).</li>
      </ul>
      <p className="mt-6 text-sm opacity-75">
        GestureTalk is a communication aid, not a medical device. It does not replace nurse call systems or clinical monitoring.
      </p>
      <Link href="/" className="mt-6 inline-block underline">← Back</Link>
    </main>
  );
}
