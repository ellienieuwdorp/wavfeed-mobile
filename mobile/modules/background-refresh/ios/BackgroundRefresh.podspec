Pod::Spec.new do |s|
  s.name = 'BackgroundRefresh'
  s.version = '1.0.0'
  s.summary = 'Runs JavaScript when iOS refreshes the app in the background'
  s.homepage = 'https://wavfeed.com'
  s.license = 'See LICENSE'
  s.author = 'wavfeed'
  s.source = { git: '' }
  s.platforms = { :ios => '16.4' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.source_files = '*.{h,m,swift}'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.dependency 'Expo'
  s.dependency 'ExpoModulesCore'
  s.dependency 'EXUpdates'
  s.dependency 'React-RCTAppDelegate'
end
