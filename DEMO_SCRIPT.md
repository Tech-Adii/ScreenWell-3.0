# ScreenWell: a three-minute mentor demo

Before sharing your screen, select **Settings → Start mentor demo**. The camera starts off. Explain that the 12 days of sample activity illustrate how ScreenWell displays trends. The banner stays visible throughout the presentation.

| Time      | Show                                                                            | Explain                                                                                                                                  |
| --------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00–0:30 | Your progress → Last 12 days | “These charts use synthetic examples of study time, posture, blinks and breaks. My own activity is stored separately.” |
| 0:30–1:00 | Demo controls → Preview break → Snooze | “I can delay this reminder and keep working. The app leaves my screen available.” |
| 1:00–1:25 | Hydration → I drank water | “The sample water log changes immediately, even offline.” |
| 1:25–1:55 | Move & reset → start a routine → pause/close                                    | “The coach uses local rules. All SVG animations, instructions, and timers are bundled. Stop if a movement hurts.”                        |
| 1:55–2:25 | Your progress → weekly charts → score explanation → export PDF                  | “These are clearly labelled sample records. Real reports use only logged/observed data. Missing camera measurements are not zero.”       |
| 2:25–2:50 | Show Camera without turning it on | “The camera is optional. ScreenWell processes video on this device and stores numerical summaries only.” |
| 2:50–3:00 | Stop screen sharing before choosing Leave demo mode | “This discards the sample session and returns me to my personal profile.” |

Optional follow-up with consent: start the camera, wait for local model loading, perform ten-second eye calibration, keep both shoulders visible and calibrate posture. Explain that frontal-camera estimates and 8 FPS sampling have accuracy limits. Do not claim diagnosis, fatigue detection certainty, measured physical distance, or clinical posture assessment.

If asked about architecture: Electron owns scheduling and SQLite. The sandboxed React renderer owns presentation. MediaPipe WASM runs in a worker at capped capture rate. CSP and a request filter enforce local runtime assets. Models and fonts are downloaded only by the developer before packaging.
