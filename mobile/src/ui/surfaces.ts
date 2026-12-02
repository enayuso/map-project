import { StyleSheet } from 'react-native';

export const surfaces = StyleSheet.create({
  floating: {
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#071F24',
    shadowOpacity: 0.17,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  control: { borderRadius: 15, minHeight: 48 },
});
