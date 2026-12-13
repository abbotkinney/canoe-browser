import unittest
from server import FRAME_SIZE, validate_frame

class FrameValidationTests(unittest.TestCase):
    def test_accepts_all_documented_modes_unchanged(self):
        for mode in (1, 2, 3):
            frame = bytes([(mode << 4) | 1]) + bytes(12)
            self.assertIs(validate_frame(frame), frame)

    def test_rejects_wrong_lengths_including_nineteen(self):
        for size in (0, 12, 14, 19):
            with self.subTest(size=size):
                with self.assertRaises(ValueError):
                    validate_frame(bytes(size))

    def test_rejects_text_frames(self):
        with self.assertRaises(ValueError):
            validate_frame("RP13")

    def test_rejects_unknown_mode(self):
        with self.assertRaises(ValueError):
            validate_frame(bytes([0x41]) + bytes(12))

if __name__ == "__main__":
    unittest.main()
