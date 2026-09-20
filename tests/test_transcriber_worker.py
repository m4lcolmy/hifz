"""The live queue must obey the same newest-window policy as the benchmark."""

import threading
from types import SimpleNamespace
from unittest.mock import Mock, patch

from PyQt6.QtCore import Qt

from src.audio.transcriber import TranscriberWorker


def test_backlog_keeps_the_newest_window():
    entered = threading.Event()
    release = threading.Event()
    done = threading.Event()
    seen = []

    class Worker(TranscriberWorker):
        def _transcribe_and_match(self, data):
            seen.append(data['audio'])
            if len(seen) == 1:
                entered.set()
                assert release.wait(5)
            else:
                done.set()

    worker = Worker(None, None, None)
    try:
        worker.process_chunk({'audio': b'first'})
        assert entered.wait(5)
        for audio in (b'old', b'middle', b'newest'):
            worker.process_chunk({'audio': audio})
        release.set()
        assert done.wait(5)
        assert seen == [b'first', b'newest']
    finally:
        release.set()
        worker.stop()


def test_finish_barrier_follows_the_last_result_even_with_a_backlog():
    entered, release, done = (threading.Event() for _ in range(3))
    seen = []

    class Worker(TranscriberWorker):
        def _transcribe_and_match(self, data):
            if not seen:
                entered.set()
                assert release.wait(5)
            seen.append(data['audio'])

    worker = Worker(None, None, None)
    def finished(session):
        seen.append(session)
        done.set()
    worker.finished.connect(finished, Qt.ConnectionType.DirectConnection)
    try:
        worker.process_chunk({'audio': b'in flight', 'session': 1})
        assert entered.wait(5)
        worker.process_chunk({'audio': b'last speech', 'session': 1})
        worker.process_chunk({'audio': b'', 'session': 1, 'final': True})
        release.set()
        assert done.wait(5)
        assert seen == [b'in flight', b'last speech', 1]
    finally:
        release.set()
        worker.stop()


def test_empty_final_transcription_still_finishes():
    done = threading.Event()
    seen = []
    worker = TranscriberWorker(None, None, None)
    worker.result_ready.connect(lambda result: seen.append(result),
                                Qt.ConnectionType.DirectConnection)
    worker.finished.connect(lambda session: done.set(),
                            Qt.ConnectionType.DirectConnection)
    try:
        with patch('src.audio.transcriber.transcribe_window', return_value=''):
            worker.process_chunk({'audio': b'\0\0' * 160, 'session': 7, 'final': True})
            assert done.wait(5)
        assert len(seen) == 1
        assert seen[0]['text'] == ''
        assert seen[0]['session'] == 7
    finally:
        worker.stop()


def test_ui_matches_at_the_latest_pointer_and_rejects_old_sessions():
    from src.ui.main_window import MainWindow
    tracker = Mock(mode='tracking', last_surah=4, last_ayah=12, last_word_index=21)
    ui = SimpleNamespace(_session_id=2, _listening=True, _finishing=False,
                         _tracker=tracker, _quran_index=object(),
                         _recorder=None, _show_mode=Mock())
    with patch('src.ui.main_window.match_for_mode') as matching:
        matching.return_value = SimpleNamespace(match=None, mode='tracking',
                                               attempted=True, skip_reason=None)
        MainWindow._on_result(ui, {'session': 1, 'text': 'stale'})
        matching.assert_not_called()
        MainWindow._on_result(ui, {'session': 2, 'text': 'current'})
        assert matching.call_args.args[3] == (4, 12, 21)
        tracker.last_word_index = 26
        MainWindow._on_result(ui, {'session': 2, 'text': 'next'})
        assert matching.call_args.args[3] == (4, 12, 26)


def test_stop_keeps_the_tracker_and_recorder_open_until_the_tail_arrives():
    from src.ui.main_window import MainWindow
    tracker, recorder = Mock(), Mock()
    recorder.finish.return_value = None
    ui = SimpleNamespace(_listening=True, _finishing=False, _session_id=3,
                         _settle_timer=Mock(), listen_btn=Mock(), _set_btn_style=Mock(),
                         _on_audio_data=Mock(), _audio_source=Mock(), _audio_io=Mock(),
                         _chunk_detector=Mock(), _chunk_ready=Mock(), _tracker=tracker,
                         _recorder=recorder, _set_status=Mock(), _closing=False,
                         _next_engine=None)
    ui._chunk_detector.flush.return_value = SimpleNamespace(data=b'tail')
    MainWindow._stop_listening(ui)
    tracker.finalize.assert_not_called()
    recorder.finish.assert_not_called()
    assert ui._chunk_ready.emit.call_args.args[0]['audio'] == b'tail'
    assert ui._finishing
    MainWindow._finish_listening(ui, 2)
    tracker.finalize.assert_not_called()
    MainWindow._finish_listening(ui, 3)
    tracker.finalize.assert_called_once()
    recorder.finish.assert_called_once()
    assert not ui._finishing
