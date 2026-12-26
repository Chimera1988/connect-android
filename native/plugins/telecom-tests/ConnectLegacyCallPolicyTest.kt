package com.connect.messenger

import org.junit.Assert.*
import org.junit.Test

class ConnectLegacyCallPolicyTest {
    @Test fun onlyUnsupportedLegacyNonTelephonyHardwareUsesAppAudio() {
        for(sdk in 28..37)for(phone in listOf(false,true))for(telecom in listOf(false,true))for(connection in listOf(false,true)){
            val expected=sdk in 29..33&&!phone&&!telecom&&!connection
            assertEquals("sdk=$sdk phone=$phone telecom=$telecom conn=$connection",expected,ConnectLegacyCallPolicy.useAppAudio(sdk,phone,telecom,connection))
        }
    }
}
