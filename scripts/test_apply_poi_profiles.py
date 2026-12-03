import json
import unittest
from unittest.mock import patch

from apply_poi_profiles import add_reviewed_places, apply_profiles


class ReviewedAdditionTests(unittest.TestCase):
    collection = "pois_test_candidate"
    place_id = "reviewed-testid"
    place = {
        "name": "Café del Río",
        "aliases": ["River Café"],
        "category": "cafe",
        "location": [16.0987, -88.8050],
    }

    @patch("apply_poi_profiles.import_documents")
    @patch("apply_poi_profiles.typesense_request")
    def test_keeps_a_new_place_at_the_same_id_on_rebuild(self, request, import_documents):
        request.return_value = (200, json.dumps({"id": "upstream-other", "name": "Hotel del Río"}).encode())
        self.assertEqual(add_reviewed_places(self.collection, {self.place_id: self.place}), 1)
        import_documents.assert_called_once_with(self.collection, [{
            **self.place, "id": self.place_id, "source": "reviewed", "osm_tag": "reviewed_place=cafe",
        }], "upsert")
        with self.assertRaises(ValueError):
            add_reviewed_places("pois_live", {self.place_id: self.place})

    @patch("apply_poi_profiles.import_documents")
    @patch("apply_poi_profiles.typesense_request")
    def test_retires_the_reviewed_id_when_a_nearby_upstream_alias_matches(self, request, import_documents):
        request.side_effect = [(200, b'{"id":"upstream","name":"River Cafe"}'), (200, b"{}")]
        self.assertEqual(add_reviewed_places(self.collection, {self.place_id: self.place}), 0)
        request.assert_called_with("DELETE", f"/collections/{self.collection}/documents/{self.place_id}")
        import_documents.assert_called_once_with(self.collection, [], "upsert")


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

    @patch("apply_poi_profiles.import_documents")
    @patch("apply_poi_profiles.typesense_request")
    def test_attaches_an_obsolete_osm_reference_to_its_reviewed_replacement(self, request, import_documents):
        branch = {"name": "Orange Walk Post Office", "source": "osm", "location": [18.080108, -88.561636]}
        obsolete = {**branch, "location": [18.080512, -88.5614841]}
        request.side_effect = [(200, json.dumps(branch)), (200, json.dumps(obsolete)), (200, b"{}")]
        apply_profiles(self.collection, {"area-376471353": {"expected_name": branch["name"]}}, {
            "9741978956": {
                "expected_source": "osm",
                "expected_name": obsolete["name"],
                "expected_location": obsolete["location"],
                "replacement_id": "area-376471353",
            },
        })
        import_documents.assert_called_once_with(self.collection, [{
            "id": "area-376471353", "aliases": [], "obsolete_osm_refs": ["node/9741978956"],
        }], "update")


if __name__ == "__main__":
    unittest.main()
