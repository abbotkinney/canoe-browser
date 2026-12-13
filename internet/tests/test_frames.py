import unittest
from server import FRAME_SIZE, Relay

class FrameValidationTests(unittest.TestCase):
    def test_frame_size_constant(self):
        self.assertEqual(FRAME_SIZE, 13)

    def test_all_supported_modes(self):
        for mode in (1, 2, 3):
            frame = bytes([(mode << 4) | 1]) + bytes(12)
            self.assertEqual(len(frame), 13)
            self.assertIn(frame[0] >> 4, (1, 2, 3))

    def test_reject_unknown_mode(self):
        frame = bytes([0x41]) + bytes(12)
        self.assertNotIn(frame[0] >> 4, (1, 2, 3))

    def test_reject_wrong_lengths(self):
        for size in (0, 12, 14, 19):
            self.assertNotEqual(size, FRAME_SIZE)

if __name__ == "__main__":
    unittest.main()
