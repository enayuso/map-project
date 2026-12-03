import unittest

from shapely.geometry import box

from build_poi_index import categorize
from merge_overture_places import overture_documents


class PlaceConflationTests(unittest.TestCase):
    def test_keeps_specific_categories_in_current_and_legacy_overture_releases(self):
        place = {
            "id": "coffee-shop",
            "geometry": {"coordinates": [-88.8069, 16.0962]},
            "properties": {
                "names": {"primary": "K'oxol's Coffee"},
                "basic_category": "eat_and_drink",
                "confidence": 0.93,
            },
        }
        district = box(-89, 16, -88, 17)
        for field in ("taxonomy", "categories"):
            with self.subTest(field=field):
                feature = {**place, "properties": {**place["properties"], field: {"primary": "coffee_shop"}}}
                document, = overture_documents([feature], district, [], "test")
                self.assertEqual(document["category"], "cafe")
                self.assertEqual(document["osm_tag"], "overture_category=coffee_shop")

    def test_nearby_library_survives_a_similarly_named_park(self):
        library = {
            "id": "library",
            "geometry": {"coordinates": [-88.80306482, 16.09997829]},
            "properties": {
                "names": {"primary": "Punta Gorda Public Library"},
                "basic_category": "library",
                "confidence": 0.8,
            },
        }
        park = {"name": "Punta Gorda Central Park", "category": "attraction", "location": [16.10059, -88.80373]}
        district = box(-89, 16, -88, 17)

        self.assertEqual(overture_documents([library], district, [park], "test")[0]["category"], "library")
        same_library = {**park, "name": "Punta Gorda Library", "category": "library"}
        self.assertEqual(overture_documents([library], district, [same_library], "test"), [])

    def test_openstreetmap_categories(self):
        self.assertEqual(categorize("library", "", ""), ("library", "amenity=library"))
        self.assertEqual(categorize("bus_station", "", ""), ("transport", "amenity=bus_station"))
        self.assertEqual(categorize("", "", "", leisure="fitness_centre"), ("fitness", "leisure=fitness_centre"))
        self.assertEqual(categorize("", "", "", leisure="park"), ("attraction", "leisure=park"))
        self.assertEqual(categorize("", "", "", aeroway="terminal"), ("transport", "aeroway=terminal"))
        self.assertEqual(categorize("cafe", "", "", leisure="fitness_centre"), ("cafe", "amenity=cafe"))


if __name__ == "__main__":
    unittest.main()
