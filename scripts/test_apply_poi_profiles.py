import json
import unittest
from unittest.mock import patch

from apply_poi_profiles import apply_profiles


class MisplacedPlaceTests(unittest.TestCase):
    collection = "pois_test_candidate"
    record = {
        "name": "Great Blue Hole",
        "source": "overture",
        "location": [17.914480531, -87.9687691952],
    }
    exclusions = {
        "test-place": {
            "expected_name": record["name"],
            "expected_location": record["location"],
        }
    }

    @patch("apply_poi_profiles.typesense_request")
    def test_removes_the_reviewed_location_from_candidate_only(self, request):
        request.side_effect = [(200, json.dumps(self.record)), (200, b"{}"), (404, b"{}")]
        apply_profiles(self.collection, {}, self.exclusions)
        apply_profiles(self.collection, {}, self.exclusions)

        path = f"/collections/{self.collection}/documents/test-place"
        self.assertEqual(
            [call.args for call in request.call_args_list],
            [("GET", path), ("DELETE", path), ("GET", path)],
        )
        with self.assertRaises(ValueError):
            apply_profiles("pois_live", {}, self.exclusions)

    @patch("apply_poi_profiles.typesense_request")
    def test_retains_an_upstream_correction(self, request):
        for change in [
            {"location": [17.3160334, -87.5347494]},
            {"name": "Local history office"},
            {"source": "osm"},
        ]:
            with self.subTest(change=change):
                request.reset_mock()
                request.return_value = (200, json.dumps({**self.record, **change}))
                apply_profiles(self.collection, {}, self.exclusions)
                request.assert_called_once_with(
                    "GET", f"/collections/{self.collection}/documents/test-place"
                )


if __name__ == "__main__":
    unittest.main()
