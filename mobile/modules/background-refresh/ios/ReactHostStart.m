#import "ReactHostStart.h"

#import <Expo/EXBundleConfiguration.h>
#import <React/RCTDevMenu.h>

void BackgroundRefreshStartHost(RCTReactNativeFactory *factory, NSURL *bundleURL)
{
  [factory.rootViewFactory
      initializeReactHostWithLaunchOptions:nil
                       bundleConfiguration:[EXBundleConfiguration configurationWithBundleURL:bundleURL]
                      devMenuConfiguration:[RCTDevMenuConfiguration defaultConfiguration]];
}

BOOL BackgroundRefreshHasHost(RCTReactNativeFactory *factory)
{
  return factory.rootViewFactory.reactHost != nil;
}
