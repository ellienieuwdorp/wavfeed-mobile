#import <Expo/RCTAppDelegateUmbrella.h>
#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

// Objective-C, since Swift cannot pass on a release build's nil dev menu configuration or see the host's type.
FOUNDATION_EXPORT void BackgroundRefreshStartHost(RCTReactNativeFactory *factory, NSURL *_Nullable bundleURL);
FOUNDATION_EXPORT BOOL BackgroundRefreshHasHost(RCTReactNativeFactory *factory);

NS_ASSUME_NONNULL_END
