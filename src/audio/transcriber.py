"""Transcribe the newest waiting window on a background thread.

Matching happens when the UI consumes the result, against its current pointer,
not the pointer captured before this and other queued windows were transcribed.
"""

import queue
import threading
import time
import numpy as np
from PyQt6.QtCore import QObject, pyqtSignal, pyqtSlot

from src.config import SAMPLE_RATE
from src.core.debug import log


def transcribe_window(model, audio) -> str:
    """Transcribe one audio window. `model` is an Engine, or a bare model.

    The engine seam lives in src/audio/engines.py. This function stays because
    it is the boundary every caller already uses — the app, the benchmark and
    the offline harnesses — and a bare faster-whisper model is still accepted
    so nothing that predates the seam has to change at once.
    """
    from src.audio.engines import Engine, WhisperEngine

    if isinstance(model, Engine):
        return model.transcribe(audio)

    # A bare WhisperModel: wrap it in the engine that knows how to drive it.
    engine = WhisperEngine.__new__(WhisperEngine)
    engine.model = model
    return engine.transcribe(audio)


class TranscriberWorker(QObject):
    """Receives audio chunks via a slot, transcribes, compares with Quran."""

    result_ready = pyqtSignal(object)
    finished = pyqtSignal(int)
    error = pyqtSignal(str)

    def __init__(self, processor, model, quran_index, parent=None):
        super().__init__(parent)
        self.processor = processor
        self.model = model
        self.quran_index = quran_index
        
        # Drain a FIFO towards its newest entry. Draining a LIFO walks back
        # to the OLDEST window, the opposite of the benchmark's drop policy.
        self._chunk_index = 0
        self._queue = queue.Queue()
        self._stop_event = threading.Event()
        self._thread = threading.Thread(target=self._run_loop, daemon=True)
        self._thread.start()

    @pyqtSlot(object)
    def process_chunk(self, data: dict):
        """Queue raw Int16 PCM chunk. UI calls this slot."""
        self._queue.put(data)
        
    def stop(self):
        """Stop the background thread cleanly."""
        self._stop_event.set()
        self._queue.put(None)
        self._thread.join()

    def _run_loop(self):
        while not self._stop_event.is_set():
            try:
                # Wait for data
                data = self._queue.get(timeout=0.1)
                if data is None:
                    continue
                
                # Drain queue to drop stale overlapping frames
                dropped = 0
                while not self._queue.empty():
                    try:
                        fresher_data = self._queue.get_nowait()
                        if fresher_data is not None:
                            if fresher_data.get("final") and not fresher_data.get("audio"):
                                fresher_data = dict(data, final=True,
                                                    session=fresher_data["session"])
                            data = fresher_data
                            dropped += 1
                    except queue.Empty:
                        break

                if data.get("audio"):
                    self._chunk_index += 1
                    if log.enabled:
                        log.audio_chunk(
                            self._chunk_index, len(data["audio"]), SAMPLE_RATE, dropped
                        )
                    self._transcribe_and_match(data)
                # The last window and this barrier travel together: draining
                # the queue cannot discard the final audio or finish ahead of it.
                if data.get("final"):
                    self.finished.emit(data["session"])
            except queue.Empty:
                continue

    def _transcribe_and_match(self, data: dict):
        """Transcribe a raw Int16 PCM chunk; return even an empty result."""
        try:
            audio_bytes = data["audio"]
            # Convert Int16 PCM bytes → float32 numpy in [-1, 1]
            audio = np.frombuffer(audio_bytes, dtype="<i2").astype(np.float32) / 32768.0
            
            t_start = time.monotonic()
            text = transcribe_window(self.model, audio)
            latency_ms = (time.monotonic() - t_start) * 1000

            if log.enabled:
                log.asr(text, latency_ms)

            self.result_ready.emit({
                "text": text,
                "session": data.get("session"),
                # Where this window sat in the session's audio, so a recorded
                # session can cut the audio at the verdicts it produced.
                "window": data.get("window"),
            })

        except Exception as e:
            log.count("asr_errors")
            log.event("ERROR", f"transcribe/match failed: {e!r}")
            self.error.emit(str(e))
