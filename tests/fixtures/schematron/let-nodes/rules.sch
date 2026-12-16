<?xml version="1.0" encoding="UTF-8"?>
<schema xmlns="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt">
  <pattern>
    <rule context="book">
      <let name="titles" value="chapter/@title"/>
      <let name="count" value="count(chapter)"/>
      <assert test="$titles = 'One'">A chapter must be called One.</assert>
      <assert test="$count &gt; 0">A book needs chapters.</assert>
    </rule>
  </pattern>
</schema>
