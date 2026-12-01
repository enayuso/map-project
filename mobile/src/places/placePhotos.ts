import type { ImageSourcePropType } from 'react-native';

type PlacePhoto = {
  source: ImageSourcePropType;
  title: string;
  alt: string;
  author: string;
  page: string;
  license: string;
  licenseUrl: string;
};

const cathedral: readonly PlacePhoto[] = [
  {
    source: require('./photos/cathedral_exterior.jpg'),
    title: "St-Johns-Cathedral-Belize-City-2010",
    alt: 'Exterior of the cathedral',
    author: 'Bjørn Christian Tørrissen',
    page: 'https://commons.wikimedia.org/wiki/File:St-Johns-Cathedral-Belize-City-2010.jpg',
    license: 'CC BY-SA 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
  },
  {
    source: require('./photos/cathedral_interior.jpg'),
    title: "Interior of St. John's Cathedral, Belize City",
    alt: 'Interior of the cathedral',
    author: 'Ian Mackenzie',
    page: 'https://commons.wikimedia.org/wiki/File:Interior_of_St._John%27s_Cathedral%2C_Belize_City.jpg',
    license: 'CC BY 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
  },
];

export function photosForPlace(osmRef?: string): readonly PlacePhoto[] | undefined {
  // The OSM building and its separately mapped entrance name the same place.
  return osmRef === 'way/130793100' || osmRef === 'node/3788208201' ? cathedral : undefined;
}
