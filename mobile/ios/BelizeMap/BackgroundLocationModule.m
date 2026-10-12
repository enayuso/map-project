// Bridges the Swift BackgroundLocationModule to JS (RCTEventEmitter subclass).
#import <React/RCTBridgeModule.h>
#import <React/RCTEventEmitter.h>

@interface RCT_EXTERN_MODULE (BackgroundLocationModule, RCTEventEmitter)

RCT_EXTERN_METHOD(start : (NSString *)reason)
RCT_EXTERN_METHOD(stop : (NSString *)reason)
RCT_EXTERN_METHOD(setKeepAwake : (BOOL)on)
RCT_EXTERN_METHOD(startSharing : (NSString *)url)
RCT_EXTERN_METHOD(stopSharing)

@end
