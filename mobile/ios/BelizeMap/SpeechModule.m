// Bridges the Swift SpeechModule to JS the legacy RCT_EXTERN_MODULE way, same
// as SpotlightModule.m / LiveActivityModule.m.
#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE (SpeechModule, NSObject)

RCT_EXTERN_METHOD(isAvailable : (NSString *)language resolver : (RCTPromiseResolveBlock)resolve rejecter : (RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(speak : (NSString *)text language : (NSString *)language rate : (double)rate resolver : (RCTPromiseResolveBlock)resolve rejecter : (RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(playAudio : (NSString *)base64 resolver : (RCTPromiseResolveBlock)resolve rejecter : (RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(stop)

@end
